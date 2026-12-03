import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'

import { openDatabase } from '../src/server/db/connection.js'
import { createGroceryService } from '../src/server/groceries/service.js'
import { createIngredientRoutes } from '../src/server/ingredients/routes.js'
import { createIngredientService } from '../src/server/ingredients/service.js'
import { createMealPlanService } from '../src/server/meal-plan/service.js'
import { createPantryService } from '../src/server/pantry/service.js'
import { createProfileService } from '../src/server/profile/service.js'
import { createRecipeService } from '../src/server/recipes/service.js'

const NOW = new Date('2026-03-02T10:00:00Z')

// Wired as app.js wires them; `fail` makes the grocery step throw.
async function withServices(run) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'platai-merge-'))
  const db = openDatabase(path.join(directory, 'test.db'))
  const options = { fail: false }
  try {
    const profileService = createProfileService(db, { now: () => NOW })
    const ingredientService = createIngredientService(db, {
      reassignFood: (fromId, intoId) => {
        recipeService.reassignFood(fromId, intoId)
        pantryService.reassignFood(fromId, intoId)
        if (options.fail) throw new Error('grocery step failed')
        groceryService.reassignFood(fromId, intoId)
      },
      recipeCounts: () => recipeService.countRecipesByFood()
    })
    const recipeService = createRecipeService(db, { ingredientService })
    const mealPlanService = createMealPlanService(db, { recipeService, profileService })
    const pantryService = createPantryService(db, { ingredientService })
    const groceryService = createGroceryService(db, { mealPlanService, recipeService, pantryService, ingredientService, profileService })
    recipeService.createRecipe({ name: 'Noodles', servings: 2, ingredients: ['2 scallions, sliced', '1 tbsp soy sauce'] })
    recipeService.createRecipe({ name: 'Salad', servings: 2, ingredients: ['3 green onions'] })
    mealPlanService.createEntry({ date: '2026-03-03', slot: 'dinner', recipe: 'noodles', servings: 2 })
    mealPlanService.createEntry({ date: '2026-03-04', slot: 'dinner', recipe: 'salad', servings: 2 })
    const food = (name) => ingredientService.listFoods({ q: name }).find((item) => item.name === name)
    return await run({ db, options, ingredientService, recipeService, pantryService, groceryService, food, routes: createIngredientRoutes(ingredientService) })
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

test('the food list counts the recipes using each food', () => withServices(({ food }) => {
  assert.equal(food('scallion').recipes, 1)
  assert.equal(food('green onion').recipes, 1)
}))

test('merging moves recipe lines and deletes the food', () => withServices(({ ingredientService, recipeService, food }) => {
  const scallion = food('scallion')
  const onion = food('green onion')
  const merged = ingredientService.mergeFood(scallion.id, { into: onion.id })
  assert.equal(merged.name, 'green onion')
  assert.equal(ingredientService.getFood(scallion.id), null)
  assert.equal(food('green onion').recipes, 2)
  // The line now shows the food it belongs to, with its own count.
  const line = recipeService.getRecipe('noodles').ingredients[0]
  assert.equal(line.foodId, onion.id)
  assert.equal(line.food, 'green onion')
  assert.equal(line.original, '2 scallions, sliced')
}))

test('pantry items combine when both foods have one', () => withServices(({ ingredientService, pantryService, food }) => {
  pantryService.addItem({ food: 'scallion', quantity: 2, note: 'in the fridge' })
  pantryService.addItem({ food: 'green onion', quantity: 3, staple: false })
  pantryService.updateItem(pantryService.listItems({ q: 'scallion' })[0].id, { staple: true })
  ingredientService.mergeFood(food('scallion').id, { into: food('green onion').id })
  const items = pantryService.listItems()
  assert.equal(items.length, 1)
  assert.deepEqual([items[0].food, items[0].quantity, items[0].staple, items[0].note], ['green onion', 5, true, 'in the fridge'])
}))

test('pantry amounts that do not compare become have some', () => withServices(({ ingredientService, pantryService, food }) => {
  pantryService.addItem({ food: 'scallion', quantity: 100, unit: 'g' })
  pantryService.addItem({ food: 'green onion', quantity: 1, unit: 'bunch' })
  ingredientService.mergeFood(food('scallion').id, { into: food('green onion').id })
  const [item] = pantryService.listItems()
  assert.deepEqual([item.quantity, item.unit], [null, null])
}))

test('a pantry item of the merged food alone moves, and nothing happens without one', () => withServices(({ ingredientService, pantryService, food }) => {
  pantryService.addItem({ food: 'scallion', quantity: 2 })
  ingredientService.mergeFood(food('scallion').id, { into: food('green onion').id })
  assert.deepEqual(pantryService.listItems().map((item) => [item.food, item.quantity]), [['green onion', 2]])
  ingredientService.mergeFood(food('soy sauce').id, { into: food('green onion').id })
  assert.equal(pantryService.listItems().length, 1)
}))

test('grocery lines move and generated lines with one key combine', () => withServices(({ ingredientService, groceryService, food }) => {
  groceryService.generate()
  groceryService.addLine({ text: '1 bunch scallions' })
  const before = groceryService.listLines().lines
  const scallion = before.find((line) => !line.manual && line.foodId === food('scallion').id)
  groceryService.updateLine(scallion.id, { checked: true })
  ingredientService.mergeFood(food('scallion').id, { into: food('green onion').id })
  const lines = groceryService.listLines().lines.filter((line) => line.foodId === food('green onion').id)
  const generated = lines.filter((line) => !line.manual)
  assert.equal(generated.length, 1)
  assert.equal(generated[0].quantity, 5)
  assert.equal(generated[0].sources.length, 2)
  // Only one of the two was checked, so the sum is not.
  assert.equal(generated[0].checked, false)
  assert.equal(lines.filter((line) => line.manual).length, 1)
  // Making the list again gives one line too; the 2 scallions checked off
  // went into the pantry and now count as green onions.
  const again = groceryService.generate().lines.filter((line) => line.foodId === food('green onion').id && !line.manual)
  assert.equal(again.length, 1)
  assert.equal(again[0].quantity, 3)
}))

test('a failed step rolls the whole merge back', () => withServices(({ options, ingredientService, recipeService, pantryService, food }) => {
  pantryService.addItem({ food: 'scallion', quantity: 2 })
  const scallion = food('scallion')
  options.fail = true
  assert.throws(() => ingredientService.mergeFood(scallion.id, { into: food('green onion').id }), /grocery step failed/)
  assert.equal(ingredientService.getFood(scallion.id).name, 'scallion')
  assert.equal(recipeService.getRecipe('noodles').ingredients[0].foodId, scallion.id)
  assert.equal(pantryService.listItems()[0].food, 'scallion')
}))

test('merge checks its input', () => withServices(({ ingredientService, food }) => {
  const id = food('scallion').id
  assert.throws(() => ingredientService.mergeFood(id, { into: id }), (error) => error.statusCode === 400)
  assert.throws(() => ingredientService.mergeFood(id, { into: 'green onion' }), (error) => error.statusCode === 400 && /into/.test(error.message))
  assert.throws(() => ingredientService.mergeFood(id, { into: 9999 }), (error) => error.statusCode === 404)
  assert.throws(() => ingredientService.mergeFood(9999, { into: id }), (error) => error.statusCode === 404)
}))

test('the merge route', () => withServices(async ({ routes, food }) => {
  const res = response()
  const handled = await routes.handle(request('POST', { into: food('green onion').id }), res, new URL(`http://platai.test/api/foods/${food('scallion').id}/merge`))
  assert.equal(handled, true)
  assert.equal(JSON.parse(res.body).food.name, 'green onion')
  const wrong = response()
  await routes.handle(request('GET'), wrong, new URL('http://platai.test/api/foods/1/merge'))
  assert.equal(wrong.statusCode, 405)
}))
