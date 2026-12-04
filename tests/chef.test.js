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
import { createIngredientService } from '../src/server/ingredients/service.js'
import { createMealPlanService } from '../src/server/meal-plan/service.js'
import { createPantryService } from '../src/server/pantry/service.js'
import { createProfileService } from '../src/server/profile/service.js'
import { createRecipeService } from '../src/server/recipes/service.js'

const NOW = new Date('2026-03-04T10:00:00Z')
const RECIPE = {
  '@type': 'Recipe',
  name: 'Cabbage Stir Fry',
  recipeYield: '2 servings',
  recipeIngredient: ['3 cups green cabbage', '1 tbsp ghee'],
  recipeInstructions: ['Fry the cabbage in the ghee.']
}

async function withAi(reply, run) {
  const requests = []
  const server = http.createServer((req, res) => {
    let raw = ''
    req.on('data', (chunk) => { raw += chunk })
    req.on('end', () => {
      requests.push(JSON.parse(raw))
      const content = reply()
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ choices: [{ message: { content: typeof content === 'string' ? content : JSON.stringify(content) } }] }))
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

async function withKitchen(aiConfig, run) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'platai-chef-'))
  const db = openDatabase(path.join(directory, 'test.db'))
  try {
    const profileService = createProfileService(db, { now: () => NOW })
    const ingredientService = createIngredientService(db)
    const pantryService = createPantryService(db, { ingredientService })
    const recipeService = createRecipeService(db, { ingredientService, pantryService, dataDir: directory, today: () => profileService.today() })
    const mealPlanService = createMealPlanService(db, { recipeService, profileService, pantryService })
    const aiService = aiConfig ? createAiService(aiConfig) : null
    const service = createChefService({ aiService, recipeService, pantryService, mealPlanService })
    recipeService.createRecipe({ name: 'Pancakes', category: 'breakfast', servings: 2, favourite: true, ingredients: ['200 g flour', '2 eggs'], steps: [{ text: 'Mix and fry.' }] })
    pantryService.addItem({ food: 'flour', quantity: 1, unit: 'kg' })
    pantryService.addItem({ food: 'salt', staple: true })
    mealPlanService.createEntry({ date: '2026-03-04', slot: 'breakfast', recipe: 'pancakes', servings: 2 })
    return await run({ service, routes: createChefRoutes(service) })
  } finally {
    db.close()
    fs.rmSync(directory, { recursive: true, force: true })
  }
}

const config = (baseUrl) => ({ enabled: true, baseUrl, apiKey: 'k', textModel: 'text-model', visionModel: '' })
const ask = (content) => ({ messages: [{ role: 'user', content }] })

test('the kitchen summary goes with the question when allowed', () => withAi(() => ({ reply: 'Make pancakes.', recipe: null }), async ({ baseUrl, requests }) => {
  await withKitchen(config(baseUrl), async ({ service }) => {
    assert.deepEqual(await service.ask(ask('What can I make?')), { reply: 'Make pancakes.', recipe: null })
    await service.ask({ ...ask('Anything?'), useKitchen: false })
    await service.ask({ ...ask('Make this lighter'), recipe: 'pancakes' })
  })
  const [withKitchenSent, without, onRecipe] = requests
  assert.equal(withKitchenSent.model, 'text-model')
  const system = withKitchenSent.messages[0].content
  assert.match(system, /flour \(1 kg\)/)
  assert.match(system, /salt \(staple\)/)
  assert.match(system, /- Pancakes \(breakfast, favourite\)/)
  assert.match(system, /2026-03-04 breakfast: Pancakes/)
  assert.deepEqual(withKitchenSent.messages.slice(1), [{ role: 'user', content: 'What can I make?' }])
  assert.doesNotMatch(without.messages[0].content, /Pancakes|flour/)
  assert.match(onRecipe.messages[0].content, /looking at their recipe "Pancakes"/)
  assert.match(onRecipe.messages[0].content, /- 200 g flour/)
  assert.match(onRecipe.messages[0].content, /1\. Mix and fry\./)
}))

test('a full recipe in the answer comes back to save, a partial one is dropped', () => {
  const replies = [{ reply: 'Try this.', recipe: RECIPE }, { reply: 'Half an idea.', recipe: { name: 'Nothing' } }, { recipe: RECIPE }, 'not json']
  return withAi(() => replies.shift(), async ({ baseUrl }) => {
    await withKitchen(config(baseUrl), async ({ service }) => {
      const full = await service.ask(ask('A cabbage recipe'))
      assert.equal(full.reply, 'Try this.')
      assert.equal(full.recipe.name, 'Cabbage Stir Fry')
      assert.equal(full.recipe['@type'], 'Recipe')
      assert.deepEqual(await service.ask(ask('Another')), { reply: 'Half an idea.', recipe: null })
      assert.equal((await service.ask(ask('Just the recipe'))).reply, 'Here is Cabbage Stir Fry.')
      await assert.rejects(service.ask(ask('Hm')), (error) => error.statusCode === 502)
    })
  })
})

test('the conversation is checked and trimmed before it is sent', () => withAi(() => ({ reply: 'ok' }), async ({ baseUrl, requests }) => {
  await withKitchen(config(baseUrl), async ({ service }) => {
    const bad = [
      null, {}, { messages: [] }, { messages: [{ role: 'system', content: 'x' }] },
      { messages: [{ role: 'user', content: '  ' }] }, { messages: [{ role: 'user', content: 'x'.repeat(4001) }] },
      { messages: [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }] },
      { ...ask('x'), useKitchen: 'yes' }, { ...ask('x'), recipe: 5 }
    ]
    for (const body of bad) await assert.rejects(service.ask(body), (error) => error.statusCode === 400)
    await assert.rejects(service.ask({ ...ask('x'), recipe: 'missing' }), (error) => error.statusCode === 404)
    assert.equal(requests.length, 0)
    const long = Array.from({ length: 13 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `${i} ${'x'.repeat(3000)}` }))
    await service.ask({ messages: long })
    const sent = requests[0].messages.slice(1)
    assert.ok(sent.length < 13)
    assert.equal(sent[0].role, 'user')
    assert.equal(sent.at(-1).content, long.at(-1).content)
  })
}))

test('without AI the chef answers 503 and the route answers', () => withAi(() => ({ reply: 'Hello.' }), async ({ baseUrl }) => {
  await withKitchen(null, async ({ service }) => {
    await assert.rejects(service.ask(ask('hi')), (error) => error.statusCode === 503)
  })
  await withKitchen(config(baseUrl), async ({ routes }) => {
    const res = { statusCode: 200, body: '', writeHead(status) { this.statusCode = status }, end(body = '') { this.body = body } }
    const req = Object.assign(Readable.from([JSON.stringify(ask('hi'))]), { method: 'POST', headers: { 'content-type': 'application/json' } })
    await routes.handle(req, res, new URL('http://platai.test/api/chef'))
    assert.equal(res.statusCode, 200)
    assert.equal(JSON.parse(res.body).reply, 'Hello.')
  })
}))
