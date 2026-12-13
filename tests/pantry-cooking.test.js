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

// Wired as app.js wires them. `broken` makes the pantry fail mid-way.
async function withKitchen(run) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'platai-cooking-'))
  const db = openDatabase(path.join(directory, 'test.db'))
  const options = { broken: false }
  try {
    const profileService = createProfileService(db, { now: () => NOW })
    const ingredientService = createIngredientService(db)
    const realPantry = createPantryService(db, { ingredientService })
    let calls = 0
    const pantryService = {
      ...realPantry,
      useStock(need) {
        if (options.broken && ++calls > 1) throw new Error('disk full')
        return realPantry.useStock(need)
      }
    }
    const recipeService = createRecipeService(db, {
      ingredientService,
      pantryService,
      pantrySetting: () => profileService.getProfile().removeUsedFromPantry,
      today: () => profileService.today()
    })
    const mealPlanService = createMealPlanService(db, { recipeService, profileService })
    recipeService.createRecipe({
      name: 'Pancakes',
      servings: 2,
      ingredients: ['200 g flour', '2 eggs', '1-2 tbsp sugar', '1 cup milk', 'salt', '1 tbsp butter (optional)']
    })
    const stock = (food) => realPantry.listItems({ q: food }).find((item) => item.food === food) ?? null
    return await run({ db, options, profileService, pantry: realPantry, recipeService, mealPlanService, stock, routes: createRecipeRoutes(recipeService, { dataDir: directory }) })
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

test('useStock subtracts in the item unit and removes what is used up', () => withKitchen(({ pantry, stock }) => {
  const flour = pantry.addItem({ food: 'flour', quantity: 1, unit: 'kg' }).item
  assert.deepEqual(pantry.useStock({ foodId: flour.foodId, quantity: 200, unit: 'g' }),
    { food: 'flour', used: { quantity: 0.2, unit: 'kg' }, left: { quantity: 0.8, unit: 'kg' } })
  const eggs = pantry.addItem({ food: 'egg', quantity: 2 }).item
  assert.deepEqual(pantry.useStock({ foodId: eggs.foodId, quantity: 3, unit: null }),
    { food: 'egg', used: { quantity: 2, unit: null }, left: null })
  assert.equal(stock('egg'), null)
}))

test('useStock leaves items it cannot measure', () => withKitchen(({ pantry, stock }) => {
  const salt = pantry.addItem({ food: 'salt', quantity: 1, unit: 'kg', staple: true }).item
  const oil = pantry.addItem({ food: 'oil' }).item
  const rice = pantry.addItem({ food: 'rice', quantity: 1, unit: 'kg' }).item
  assert.equal(pantry.useStock({ foodId: salt.foodId, quantity: 10, unit: 'g' }), null)
  assert.equal(pantry.useStock({ foodId: oil.foodId, quantity: 2, unit: 'tbsp' }), null)
  assert.equal(pantry.useStock({ foodId: rice.foodId }), null)
  assert.equal(pantry.useStock({ foodId: rice.foodId, quantity: 1, unit: 'cup' }), null)
  assert.equal(pantry.useStock({ foodId: rice.foodId, quantity: 1, unit: 'pinch' }), null)
  assert.equal(pantry.useStock({ foodId: 9999, quantity: 1, unit: 'g' }), null)
  assert.equal(stock('rice').quantity, 1)
  assert.equal(stock('salt').quantity, 1)
}))

test('cooking takes scaled amounts when asked', () => withKitchen(({ pantry, recipeService, stock }) => {
  pantry.addItem({ food: 'flour', quantity: 1, unit: 'kg' })
  pantry.addItem({ food: 'egg', quantity: 6 })
  pantry.addItem({ food: 'sugar', quantity: 100, unit: 'g' })
  pantry.addItem({ food: 'butter', quantity: 250, unit: 'g' })
  pantry.addItem({ food: 'salt', staple: true })
  // Twice the recipe: 400 g flour, 4 eggs, 4 tbsp sugar (a range's upper end).
  const { entry, pantry: result } = recipeService.cook('pancakes', { servings: 4, usePantry: true })
  assert.equal(entry.servings, 4)
  assert.deepEqual(result.used.map((change) => change.food).sort(), ['egg', 'flour'])
  assert.equal(stock('flour').quantity, 0.6)
  assert.equal(stock('egg').quantity, 2)
  // Sugar is in grams and the recipe in tbsp: not comparable, left alone.
  assert.equal(stock('sugar').quantity, 100)
  // Optional butter is not taken.
  assert.equal(stock('butter').quantity, 250)
  assert.ok(stock('salt'))
}))

test('the profile setting decides when the request does not', () => withKitchen(({ pantry, profileService, recipeService, stock }) => {
  pantry.addItem({ food: 'flour', quantity: 1, unit: 'kg' })
  // "ask" is the default: an API cook without usePantry leaves the pantry.
  assert.equal(recipeService.cook('pancakes', {}).pantry, null)
  assert.equal(stock('flour').quantity, 1)
  profileService.updateProfile({ removeUsedFromPantry: 'always' })
  assert.equal(recipeService.cook('pancakes', {}).pantry.used.length, 1)
  assert.equal(stock('flour').quantity, 0.8)
  assert.equal(recipeService.cook('pancakes', { usePantry: false }).pantry, null)
  profileService.updateProfile({ removeUsedFromPantry: 'never' })
  assert.equal(recipeService.cook('pancakes', {}).pantry, null)
  assert.equal(recipeService.cook('pancakes', { usePantry: true }).pantry.used.length, 1)
  assert.equal(stock('flour').quantity, 0.6)
}))

test('a pantry failure keeps the cook and leaves the pantry as it was', () => withKitchen(({ options, pantry, recipeService, stock }) => {
  pantry.addItem({ food: 'flour', quantity: 1, unit: 'kg' })
  pantry.addItem({ food: 'egg', quantity: 6 })
  options.broken = true
  const { entry, pantry: result } = recipeService.cook('pancakes', { usePantry: true })
  assert.ok(entry.id)
  assert.deepEqual(result, { used: [], error: 'The pantry could not be updated.' })
  assert.equal(stock('flour').quantity, 1)
  assert.equal(stock('egg').quantity, 6)
  assert.equal(recipeService.listCookLog({ recipe: 'pancakes' }).total, 1)
}))

test('a bad usePantry is refused before anything is logged', () => withKitchen(({ recipeService }) => {
  assert.throws(() => recipeService.cook('pancakes', { usePantry: 'yes' }), (error) => error.statusCode === 400 && /usePantry/.test(error.message))
  assert.equal(recipeService.listCookLog({ recipe: 'pancakes' }).total, 0)
}))

test('a plan entry marked cooked takes its planned servings', () => withKitchen(({ pantry, mealPlanService, stock }) => {
  pantry.addItem({ food: 'flour', quantity: 1, unit: 'kg' })
  const entry = mealPlanService.createEntry({ date: '2026-03-02', slot: 'breakfast', recipe: 'pancakes', servings: 1 })
  const result = mealPlanService.markCooked(entry.id, { usePantry: true })
  assert.equal(result.entry.cooked, true)
  assert.equal(result.pantry.used[0].food, 'flour')
  assert.equal(stock('flour').quantity, 0.9)
  const other = mealPlanService.createEntry({ date: '2026-03-02', slot: 'dinner', recipe: 'pancakes', servings: 1 })
  assert.throws(() => mealPlanService.markCooked(other.id, { usePantry: 1 }), (error) => error.statusCode === 400)
  assert.equal(mealPlanService.markCooked(other.id, {}).pantry, null)
}))

test('the cooked route answers with the entry and the pantry change', () => withKitchen(async ({ pantry, routes }) => {
  pantry.addItem({ food: 'egg', quantity: 6 })
  const res = response()
  await routes.handle(request('POST', { usePantry: true }), res, new URL('http://platai.test/api/recipes/pancakes/cooked'))
  assert.equal(res.statusCode, 201)
  const body = JSON.parse(res.body)
  assert.ok(body.entry.id)
  assert.deepEqual(body.pantry.used, [{ food: 'egg', used: { quantity: 2, unit: null }, left: { quantity: 4, unit: null } }])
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

test('cooking and can-make find a pantry item under another name for the food', () => withKitchen(({ pantry, recipeService }) => {
  recipeService.createRecipe({ name: 'Curry', servings: 2, ingredients: ['2 tsp ground cumin', '3 cloves garlic'] })
  const cumin = pantry.addItem({ food: 'cumin', quantity: 100, unit: 'g' }).item
  pantry.addItem({ food: 'garlic clove' })
  const recipe = recipeService.getRecipe('curry')
  const ground = recipe.ingredients.find((line) => /cumin/.test(line.original))
  const change = pantry.useStock({ foodId: ground.foodId, quantity: 50, unit: 'g' })
  assert.deepEqual(change, { food: 'cumin', used: { quantity: 50, unit: 'g' }, left: { quantity: 50, unit: 'g' } })
  assert.equal(pantry.getItem(cumin.id).quantity, 50)
  const names = recipeService.listRecipes({ canMake: '1' }).recipes.map((summary) => summary.name)
  assert.ok(names.includes('Curry'))
  assert.ok(!names.includes('Pancakes'))
}))
