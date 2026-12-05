import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'

import { createAiService } from '../src/server/ai/service.js'
import { createChefRoutes } from '../src/server/chef/routes.js'
import { createChefService } from '../src/server/chef/service.js'
import { openDatabase } from '../src/server/db/connection.js'
import { createImportService } from '../src/server/imports/service.js'
import { createIngredientService } from '../src/server/ingredients/service.js'
import { createMealPlanService } from '../src/server/meal-plan/service.js'
import { createPantryService } from '../src/server/pantry/service.js'
import { createProfileService } from '../src/server/profile/service.js'
import { createRecipeService } from '../src/server/recipes/service.js'

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64)])
const RECIPE = {
  '@type': 'Recipe',
  name: 'Cabbage Stir Fry',
  description: 'Quick and crisp.',
  recipeYield: '3 servings',
  recipeIngredient: ['3 cups green cabbage', '1 tbsp ghee'],
  recipeInstructions: ['Fry the cabbage in the ghee.']
}

// A fake OpenAI-compatible service: `chat(body)` answers chat requests,
// pictures come back as a small JPEG.
async function withAi(chat, run) {
  const requests = []
  const server = http.createServer((req, res) => {
    let raw = ''
    req.on('data', (chunk) => { raw += chunk })
    req.on('end', () => {
      const body = JSON.parse(raw)
      requests.push({ url: req.url, body })
      const answer = req.url.endsWith('/images/generations')
        ? { data: [{ b64_json: JPEG.toString('base64'), mime_type: 'image/jpeg' }] }
        : { choices: [{ message: { content: JSON.stringify(chat(body)) } }] }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify(answer))
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    return await run({ baseUrl: `http://127.0.0.1:${server.address().port}/v1`, requests })
  } finally {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  }
}

async function withChef(baseUrl, run, { imageModel = 'image-model' } = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'platai-chef-tools-'))
  const db = openDatabase(path.join(directory, 'test.db'))
  try {
    const profileService = createProfileService(db)
    const ingredientService = createIngredientService(db)
    const pantryService = createPantryService(db, { ingredientService })
    const recipeService = createRecipeService(db, { ingredientService, pantryService, dataDir: directory, today: () => profileService.today() })
    const mealPlanService = createMealPlanService(db, { recipeService, profileService, pantryService })
    const aiService = createAiService({ enabled: true, baseUrl, apiKey: 'k', textModel: 'text-model', visionModel: '', imageModel })
    const importService = createImportService(db, { recipeService, aiService })
    const service = createChefService({ aiService, recipeService, pantryService, mealPlanService, importService, defaultServings: () => 3 })
    recipeService.createRecipe({ name: 'Pancakes', category: 'breakfast', servings: 2, ingredients: ['200 g flour', '2 eggs'], steps: [{ text: 'Mix and fry.' }] })
    pantryService.addItem({ food: 'cabbage', quantity: 1 })
    return await run({ service, importService, recipeService, routes: createChefRoutes(service), directory })
  } finally {
    db.close()
    fs.rmSync(directory, { recursive: true, force: true })
  }
}

const rejects400 = (promise) => assert.rejects(promise, (error) => error.statusCode === 400)

test('create sends the request with the kitchen and returns the recipe', () => withAi(() => ({ recipe: RECIPE, note: 'Buy ghee.' }), async ({ baseUrl, requests }) => {
  await withChef(baseUrl, async ({ service }) => {
    const result = await service.create({ idea: 'something with cabbage', maxMinutes: 30, pantry: 'only', avoid: 'dairy' })
    assert.equal(result.recipe.name, 'Cabbage Stir Fry')
    assert.equal(result.note, 'Buy ghee.')
    const [{ body }] = requests
    assert.match(body.messages[0].content, /Pantry \(1 items\): cabbage/)
    assert.equal(body.messages[1].content, 'Dish: something with cabbage\nServings: 3\nTime limit: 30 minutes in total\nAvoid: dairy\nPantry: only (only what is in the pantry)')
    await service.create({ idea: 'soup', useKitchen: false, pantry: 'only', exclude: ['Cabbage Stir Fry'] })
    assert.match(requests[1].body.messages[1].content, /Make something different from: Cabbage Stir Fry$/)
    assert.doesNotMatch(requests[1].body.messages[0].content, /cabbage/)
    assert.match(requests[1].body.messages[1].content, /Pantry: any/)
    for (const body of [{}, { idea: ' ' }, { idea: 'x', pantry: 'some' }, { idea: 'x', servings: 0 }, { idea: 'x', maxMinutes: 2 }, { idea: 'x', method: 'grill' }, { idea: 'x'.repeat(301) }, { idea: 'x', exclude: 'a' }, { idea: 'x', exclude: [1] }]) {
      await rejects400(service.create(body))
    }
  })
}))

test('a recipe that is not complete is an error, not a card', () => withAi(() => ({ recipe: { name: 'Nothing' } }), async ({ baseUrl }) => {
  await withChef(baseUrl, async ({ service }) => {
    await assert.rejects(service.create({ idea: 'x' }), (error) => error.statusCode === 502 && /could not write/.test(error.message))
  })
}))

test('ideas link library recipes by name', () => withAi(() => ({
  ideas: [
    { name: 'pancakes', why: 'You have flour.', missing: ['eggs'], library: true },
    { name: 'Cabbage Slaw', why: 'Uses the cabbage.', missing: [], library: false },
    { name: 'Made Up Library Dish', why: 'x', library: true },
    { name: 'A fourth', why: 'dropped' }
  ]
}), async ({ baseUrl }) => {
  await withChef(baseUrl, async ({ service }) => {
    const { ideas } = await service.ideas()
    assert.deepEqual(ideas.map((idea) => [idea.name, idea.library, idea.slug]), [['pancakes', true, 'pancakes'], ['Cabbage Slaw', false, null], ['Made Up Library Dish', false, null]])
    assert.deepEqual(ideas[0].missing, ['eggs'])
  })
}))

test('change rewrites a library recipe or one Chef wrote', () => withAi(() => ({ recipe: { ...RECIPE, name: 'Vegan Pancakes' }, changes: ['Swapped eggs for flax'] }), async ({ baseUrl, requests }) => {
  await withChef(baseUrl, async ({ service }) => {
    const result = await service.change({ recipe: 'pancakes', change: 'make it vegan' })
    assert.equal(result.recipe.name, 'Vegan Pancakes')
    assert.deepEqual(result.changes, ['Swapped eggs for flax'])
    const sent = requests[0].body.messages[1].content
    assert.match(sent, /"name":"Pancakes"/)
    assert.match(sent, /"recipeIngredient":\["200 g flour","2 eggs"\]/)
    assert.match(sent, /Change: make it vegan$/)
    await service.change({ recipe: RECIPE, change: 'less spicy', useKitchen: false })
    assert.match(requests[1].body.messages[1].content, /Cabbage Stir Fry/)
    await rejects400(service.change({ recipe: RECIPE }))
    await rejects400(service.change({ recipe: { name: 'x' }, change: 'y' }))
    await assert.rejects(service.change({ recipe: 'missing', change: 'y' }), (error) => error.statusCode === 404)
  })
}))

test('a picture is stored and can be saved to the inbox with its recipe', () => withAi(() => ({}), async ({ baseUrl, requests }) => {
  await withChef(baseUrl, async ({ service, importService, routes, directory }) => {
    const { image } = await service.picture({ recipe: RECIPE })
    assert.match(image, /^\/media\/recipes\/[a-z0-9-]+\.jpg$/)
    assert.ok(fs.existsSync(path.join(directory, 'media', 'recipes', image.split('/').pop())))
    const [{ url, body }] = requests
    assert.equal(url, '/v1/images/generations')
    assert.equal(body.model, 'image-model')
    assert.match(body.prompt, /Cabbage Stir Fry: Quick and crisp\./)
    assert.match(body.prompt, /No text/)
    const library = await service.picture({ recipe: 'pancakes' })
    assert.match(library.image, /^\/media\/recipes\//)

    const res = { statusCode: 200, body: '', writeHead(status) { this.statusCode = status }, end(text = '') { this.body = text } }
    const req = Object.assign(Readable.from([JSON.stringify({ recipe: RECIPE, image })]), { method: 'POST', headers: { 'content-type': 'application/json' } })
    await routes.handle(req, res, new URL('http://platai.test/api/chef/save'))
    assert.equal(res.statusCode, 201)
    const { item } = JSON.parse(res.body)
    assert.equal(item.sourceType, 'chef')
    assert.equal(item.image, image)
    assert.equal(item.draft.name, 'Cabbage Stir Fry')
    assert.equal(importService.listItems().length, 1)
    assert.throws(() => service.save({ recipe: RECIPE, image: '/media/recipes/nothere-0123456789abcdef.jpg' }), (error) => error.statusCode === 400)
    assert.throws(() => service.save({ recipe: RECIPE, image: 'https://example.com/a.jpg' }), (error) => error.statusCode === 400)
    assert.throws(() => service.save({ recipe: 'pancakes' }), (error) => error.statusCode === 400)
    assert.equal(service.save({ recipe: RECIPE }).image, null)
  })
}))

test('pictures need an image model', () => withAi(() => ({}), async ({ baseUrl, requests }) => {
  await withChef(baseUrl, async ({ service }) => {
    await assert.rejects(service.picture({ recipe: RECIPE }), (error) => error.statusCode === 503 && /AI_IMAGE_MODEL/.test(error.message))
  }, { imageModel: '' })
  assert.equal(requests.length, 0)
}))

test('an inbox item can take a new picture or lose it', () => withAi(() => ({}), async ({ baseUrl }) => {
  await withChef(baseUrl, async ({ service, importService }) => {
    const item = service.save({ recipe: RECIPE })
    const { image } = await service.picture({ recipe: RECIPE })
    assert.equal(importService.updateItem(item.id, { image }).image, image)
    assert.equal(importService.updateItem(item.id, { draft: { ...item.draft, name: 'Renamed' } }).image, image)
    assert.equal(importService.updateItem(item.id, { image: null }).image, null)
    for (const bad of ['/media/recipes/nothere-0123456789abcdef.jpg', 'https://example.com/a.jpg', 5]) {
      assert.throws(() => importService.updateItem(item.id, { image: bad }), (error) => error.statusCode === 400)
    }
  })
}))

test('create can ask for a slow cooker or make-ahead recipe', () => withAi(() => ({ recipe: RECIPE }), async ({ baseUrl, requests }) => {
  await withChef(baseUrl, async ({ service }) => {
    await service.create({ idea: 'pulled pork', maxMinutes: 30, method: 'slow-cooker', useKitchen: false })
    assert.match(requests[0].body.messages[1].content, /Time limit: 30 minutes of hands-on work\nMethod: slow cooker: about 15 minutes of hands-on work/)
    await service.create({ idea: 'lasagna', maxMinutes: 120, method: 'make-ahead', useKitchen: false })
    assert.match(requests[1].body.messages[1].content, /Time limit: 120 minutes in total\nMethod: make ahead/)
  })
}))
