import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'

import { openDatabase } from '../src/server/db/connection.js'
import { createIngredientService } from '../src/server/ingredients/service.js'
import { createMealPlanService } from '../src/server/meal-plan/service.js'
import { createPantryService } from '../src/server/pantry/service.js'
import { createProfileService } from '../src/server/profile/service.js'
import { createRecipeRoutes } from '../src/server/recipes/routes.js'
import { createRecipeService } from '../src/server/recipes/service.js'

const NOW = new Date('2026-03-02T10:00:00Z')

// Wired as app.js wires them.
async function withKitchen(run) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'platai-cooking-'))
  const db = openDatabase(path.join(directory, 'test.db'))
  try {
    const profileService = createProfileService(db, { now: () => NOW })
    const ingredientService = createIngredientService(db)
    const pantry = createPantryService(db, { ingredientService })
    const recipeService = createRecipeService(db, {
      ingredientService,
      pantryService: pantry,
      today: () => profileService.today()
    })
    const mealPlanService = createMealPlanService(db, { recipeService, profileService })
    recipeService.createRecipe({
      name: 'Pancakes',
      servings: 2,
      ingredients: ['200 g flour', '2 eggs', '1-2 tbsp sugar', '1 cup milk', 'salt', '1 tbsp butter (optional)']
    })
    const stock = (food) => pantry.listItems({ q: food }).find((item) => item.food === food) ?? null
    return await run({ db, profileService, pantry, recipeService, mealPlanService, stock, routes: createRecipeRoutes(recipeService, { dataDir: directory }) })
  } finally {
    db.close()
    fs.rmSync(directory, { recursive: true, force: true })
  }
}

function request(method, body) {
  const req = Readable.from(body === undefined ? [] : [JSON.stringify(body)])
  return Object.assign(req, { method, headers: { 'content-type': 'application/json' } })
}

function response() {
  return { statusCode: 200, body: '', writeHead(status) { this.statusCode = status }, end(body = '') { this.body = body } }
}

test('cooking leaves the pantry as it is', () => withKitchen(async ({ pantry, recipeService, mealPlanService, routes, stock }) => {
  pantry.addItem({ food: 'flour', quantity: 1, unit: 'kg' })
  pantry.addItem({ food: 'egg', quantity: 6 })
  // usePantry from an older client is ignored, not refused.
  const cooked = recipeService.cook('pancakes', { servings: 4, usePantry: true })
  assert.deepEqual(Object.keys(cooked), ['entry'])
  assert.equal(cooked.entry.servings, 4)

  const entry = mealPlanService.createEntry({ date: '2026-03-02', slot: 'breakfast', recipe: 'pancakes', servings: 1 })
  const marked = mealPlanService.markCooked(entry.id, { usePantry: true })
  assert.equal(marked.entry.cooked, true)
  assert.equal(marked.pantry, undefined)

  const res = response()
  await routes.handle(request('POST', { usePantry: true }), res, new URL('http://platai.test/api/recipes/pancakes/cooked'))
  assert.equal(res.statusCode, 201)
  assert.deepEqual(Object.keys(JSON.parse(res.body)), ['entry'])

  assert.equal(stock('flour').quantity, 1)
  assert.equal(stock('egg').quantity, 6)
  assert.equal(recipeService.listCookLog({ recipe: 'pancakes' }).total, 3)
  assert.equal(pantry.useStock, undefined)
}))

test('can make now lists recipes whose required foods are all in the pantry', () => withKitchen(({ pantry, recipeService }) => {
  recipeService.createRecipe({ name: 'Toast', servings: 1, ingredients: ['1 slice bread', 'butter (optional)'] })
  recipeService.createRecipe({ name: 'Water', servings: 1, ingredients: [] })
  const names = (query = {}) => recipeService.listRecipes({ canMake: '1', ...query }).recipes.map((recipe) => recipe.name)
  assert.deepEqual(names(), [])
  // Any item counts: an amount, "have some" or a staple.
  pantry.addItem({ food: 'bread', quantity: 1 })
  assert.deepEqual(names(), ['Toast'])
  pantry.addItem({ food: 'flour', quantity: 1, unit: 'kg' })
  pantry.addItem({ food: 'egg' })
  pantry.addItem({ food: 'sugar', staple: true })
  pantry.addItem({ food: 'salt', staple: true })
  assert.deepEqual(names(), ['Toast'])
  // Milk is the last required food for pancakes; butter there is optional.
  pantry.addItem({ food: 'milk', quantity: 1, unit: 'l' })
  assert.deepEqual(names(), ['Pancakes', 'Toast'])
  assert.deepEqual(names({ q: 'toast' }), ['Toast'])
  assert.equal(recipeService.listRecipes({ canMake: '1' }).total, 2)
  assert.equal(recipeService.listRecipes({}).total, 3)
}))

test('can make now finds a pantry item under another name for the food', () => withKitchen(({ pantry, recipeService }) => {
  recipeService.createRecipe({ name: 'Curry', servings: 2, ingredients: ['2 tsp ground cumin', '3 cloves garlic'] })
  pantry.addItem({ food: 'cumin', quantity: 100, unit: 'g' })
  pantry.addItem({ food: 'garlic clove' })
  const names = recipeService.listRecipes({ canMake: '1' }).recipes.map((summary) => summary.name)
  assert.ok(names.includes('Curry'))
  assert.ok(!names.includes('Pancakes'))
}))
