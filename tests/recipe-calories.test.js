import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { createAiService } from '../src/server/ai/service.js'
import { createChefService } from '../src/server/chef/service.js'
import { openDatabase } from '../src/server/db/connection.js'
import { parseCalories, recipeToDraft } from '../src/server/imports/schema-org.js'
import { createImportService } from '../src/server/imports/service.js'
import { createIngredientService } from '../src/server/ingredients/service.js'
import { createPantryService } from '../src/server/pantry/service.js'
import { toSchemaOrg } from '../src/server/recipes/export.js'
import { createRecipeService } from '../src/server/recipes/service.js'

async function withAi(answer, run) {
  const requests = []
  const server = http.createServer((req, res) => {
    let raw = ''
    req.on('data', (chunk) => { raw += chunk })
    req.on('end', () => {
      requests.push(JSON.parse(raw))
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) } }] }))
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

async function withRecipes(run, baseUrl = 'http://127.0.0.1:9/v1') {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'platai-calories-'))
  const db = openDatabase(path.join(directory, 'test.db'))
  try {
    const ingredientService = createIngredientService(db)
    const pantryService = createPantryService(db, { ingredientService })
    const recipeService = createRecipeService(db, { ingredientService, pantryService, dataDir: directory })
    const aiService = createAiService({ enabled: true, baseUrl, apiKey: 'k', textModel: 'text-model', visionModel: '', imageModel: '' })
    const importService = createImportService({ recipeService, aiService })
    const chef = createChefService({ aiService, recipeService, pantryService, importService })
    return await run({ recipeService, importService, chef })
  } finally {
    db.close()
    fs.rmSync(directory, { recursive: true, force: true })
  }
}

const SOUP = { name: 'Soup', servings: 4, ingredients: ['1 onion', '1 l stock'], steps: [{ text: 'Simmer.' }] }

test('schema.org calories are read per serving, kJ converted', () => {
  assert.equal(parseCalories({ calories: '350 calories' }), 350)
  assert.equal(parseCalories({ '@type': 'NutritionInformation', calories: '412 kcal' }), 412)
  assert.equal(parseCalories([{ calories: 299.6 }]), 300)
  assert.equal(parseCalories({ calories: '1470 kJ' }), 351)
  assert.equal(parseCalories({ calories: 'unknown' }), null)
  assert.equal(parseCalories({ calories: '0' }), null)
  assert.equal(parseCalories(undefined), null)
  const { draft } = recipeToDraft({ name: 'Soup', recipeIngredient: ['1 onion'], nutrition: { calories: '350 calories' } })
  assert.deepEqual([draft.calories, draft.caloriesEstimated], [350, false])
})

test('a recipe keeps its calories; a typed number is not an estimate', () => withRecipes(({ recipeService }) => {
  const created = recipeService.createRecipe({ ...SOUP, calories: 300, caloriesEstimated: true })
  assert.deepEqual([created.calories, created.caloriesEstimated], [300, true])
  const typed = recipeService.updateRecipe(created.slug, { calories: 280 })
  assert.deepEqual([typed.calories, typed.caloriesEstimated], [280, false])
  const cleared = recipeService.updateRecipe(created.slug, { calories: null })
  assert.deepEqual([cleared.calories, cleared.caloriesEstimated], [null, false])
  assert.throws(() => recipeService.updateRecipe(created.slug, { calories: 0 }), (error) => error.statusCode === 400)
  assert.throws(() => recipeService.updateRecipe(created.slug, { calories: 12.5 }), (error) => error.statusCode === 400)
  assert.throws(() => recipeService.updateRecipe(created.slug, { caloriesEstimated: true }), (error) => error.statusCode === 400)
}))

test('exports carry calories and a Platai export brings them back', () => withRecipes(({ recipeService, importService }) => {
  const recipe = recipeService.createRecipe({ ...SOUP, calories: 300, caloriesEstimated: true })
  const json = toSchemaOrg(recipe)
  assert.deepEqual(json.nutrition, { '@type': 'NutritionInformation', calories: '300 calories' })
  const { recipes: [added] } = importService.importJson(json)
  const copy = recipeService.getRecipe(added.slug)
  assert.deepEqual([copy.calories, copy.caloriesEstimated], [300, true])
  assert.equal(toSchemaOrg(recipeService.createRecipe({ ...SOUP, name: 'Plain' })).nutrition, undefined)
}))

test('Chef estimates calories for a library recipe and marks its own recipes estimated', () => withAi({ calories: 245.4 }, async ({ baseUrl, requests }) => {
  await withRecipes(async ({ recipeService, importService, chef }) => {
    const recipe = recipeService.createRecipe(SOUP)
    assert.deepEqual(await chef.calories({ recipe: recipe.slug }), { calories: 245 })
    assert.match(requests[0].messages[1].content, /"recipeYield":"4 servings"/)
    assert.equal(recipeService.getRecipe(recipe.slug).calories, null)
    const saved = importService.saveChefRecipe({ '@type': 'Recipe', name: 'Stew', recipeIngredient: ['1 onion'], recipeInstructions: ['Cook.'], nutrition: { calories: '450 calories' } })
    const stew = recipeService.getRecipe(saved.slug)
    assert.deepEqual([stew.calories, stew.caloriesEstimated], [450, true])
  }, baseUrl)
}))

test('an estimate the AI cannot give is a clear error', () => withAi({ calories: null }, async ({ baseUrl }) => {
  await withRecipes(async ({ recipeService, chef }) => {
    const recipe = recipeService.createRecipe(SOUP)
    await assert.rejects(chef.calories({ recipe: recipe.slug }), (error) => error.statusCode === 422)
  }, baseUrl)
}))
