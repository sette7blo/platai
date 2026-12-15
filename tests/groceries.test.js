import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'

import { openDatabase } from '../src/server/db/connection.js'
import { createGroceryRoutes } from '../src/server/groceries/routes.js'
import { createGroceryService } from '../src/server/groceries/service.js'
import { createIngredientService } from '../src/server/ingredients/service.js'
import { createMealPlanService } from '../src/server/meal-plan/service.js'
import { createPantryService } from '../src/server/pantry/service.js'
import { createProfileService } from '../src/server/profile/service.js'
import { createRecipeService } from '../src/server/recipes/service.js'

// 2026-03-02 is a Monday; the profile week runs to Sunday 2026-03-08.
const NOW = new Date('2026-03-02T10:00:00Z')

async function withGroceries(run) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'platai-groceries-'))
  const db = openDatabase(path.join(directory, 'test.db'))
  try {
    const profileService = createProfileService(db, { now: () => NOW })
    const ingredientService = createIngredientService(db)
    const recipeService = createRecipeService(db, { ingredientService })
    const mealPlanService = createMealPlanService(db, { recipeService, profileService })
    const pantryService = createPantryService(db, { ingredientService })
    const service = createGroceryService(db, { mealPlanService, recipeService, pantryService, ingredientService, profileService })
    recipeService.createRecipe({
      name: 'Pancakes',
      servings: 2,
      ingredients: ['1 cup flour', '2 eggs', '1-2 tbsp sugar', 'salt', '1 tbsp butter (optional)', 'berries']
    })
    recipeService.createRecipe({
      name: 'Bread',
      servings: 4,
      ingredients: ['8 tbsp flour', '1 egg', '2 cans tomatoes', '1 pinch salt']
    })
    // Pancakes for 4 (twice the recipe), bread as written.
    mealPlanService.createEntry({ date: '2026-03-03', slot: 'breakfast', recipe: 'pancakes', servings: 4 })
    mealPlanService.createEntry({ date: '2026-03-04', slot: 'dinner', recipe: 'bread', servings: 4 })
    mealPlanService.createEntry({ date: '2026-03-04', slot: 'lunch', note: 'Leftovers' })
    // Next week: outside the default range.
    mealPlanService.createEntry({ date: '2026-03-10', slot: 'dinner', recipe: 'bread', servings: 8 })
    return await run({
      db, service, pantryService, profileService, ingredientService, recipeService, mealPlanService, routes: createGroceryRoutes(service)
    })
  } finally {
    db.close()
    fs.rmSync(directory, { recursive: true, force: true })
  }
}

const byFood = (lines) => Object.fromEntries(lines.map((line) => [line.food ?? line.text, line]))

function request(method, body) {
  const req = Readable.from(body === undefined ? [] : [JSON.stringify(body)])
  return Object.assign(req, { method, headers: { 'content-type': 'application/json' } })
}

function response() {
  return {
    statusCode: 200,
    headers: {},
    body: '',
    writeHead(status, headers = {}) { this.statusCode = status; Object.assign(this.headers, headers) },
    end(body = '') { this.body = body }
  }
}

async function call(routes, method, pathname, body) {
  const res = response()
  const handled = await routes.handle(request(method, body), res, new URL(`http://platai.test${pathname}`))
  return { handled, status: res.statusCode, res }
}

test('the migration adds the grocery tables', () => withGroceries(({ db }) => {
  const columns = db.prepare('PRAGMA table_info(grocery_lines)').all().map((column) => column.name)
  assert.deepEqual(columns, ['id', 'food_id', 'quantity', 'unit', 'text', 'category', 'checked', 'manual', 'merge_key', 'sources', 'created_at', 'updated_at', 'pantry_item_id', 'pantry_quantity'])
  const insert = db.prepare("INSERT INTO grocery_lines (text, merge_key, manual) VALUES ('x', 'k', ?)")
  insert.run(0)
  assert.throws(() => insert.run(0), /UNIQUE/)
  insert.run(1)
}))

test('generating scales, merges by food and skips optional lines and notes', () => withGroceries(({ service }) => {
  const { lines, range } = service.generate()
  assert.deepEqual([range.from, range.to], ['2026-03-02', '2026-03-08'])
  const food = byFood(lines)
  assert.deepEqual(Object.keys(food).sort(), ['berries', 'eggs', 'flour', 'salt', 'sugar', 'tomatoes'])
  // 2 cups from pancakes and 8 tbsp from bread.
  assert.equal(food.flour.display, '2 1/2 cups')
  assert.deepEqual([food.flour.quantity, food.flour.unit], [2.5, 'cup'])
  assert.equal(food.flour.sources.length, 2)
  // Four from pancakes, one from bread; counts are plural.
  assert.deepEqual([food.eggs.quantity, food.eggs.unit, food.eggs.display], [5, null, '5'])
  // A range uses its upper end, scaled: one source keeps its unit.
  assert.equal(food.sugar.display, '4 tbsp')
  assert.equal(food.tomatoes.display, '2 cans')
  // "salt" and "1 pinch salt" make one line with no amount.
  assert.deepEqual([food.salt.quantity, food.salt.display], [null, ''])
  assert.ok(lines.every((line) => !line.manual && !line.checked))
}))

test('generated lines read as the recipes wrote the food', () => withGroceries(({ service, recipeService, mealPlanService, ingredientService }) => {
  recipeService.createRecipe({ name: 'Salsa', servings: 2, ingredients: ['1 can tomato', '2 cloves minced garlic', 'a few small peppers', '1 large onion'] })
  mealPlanService.createEntry({ date: '2026-03-05', slot: 'dinner', recipe: 'salsa', servings: 2 })
  const food = byFood(service.generate().lines)
  // "tomatoes" in one recipe and "tomato" in another: the plural wins.
  assert.equal(food.tomatoes.display, '3 cans')
  assert.equal(food.garlic.display, '2 cloves')
  assert.ok(food.peppers)
  // Counted lines follow the count.
  assert.ok(food.onion)
  assert.equal(service.exportText().includes('- 3 cans tomatoes'), true)
  // A renamed food shows its new name.
  const tomato = ingredientService.listFoods({ q: 'tomato' })[0]
  ingredientService.updateFood(tomato.id, { name: 'plum tomato' })
  assert.equal(byFood(service.listLines().lines)['plum tomato'].display, '3 cans')
}))

test('the range defaults to the rest of the week and is checked', () => withGroceries(({ service }) => {
  assert.deepEqual(service.listLines(), { lines: [], range: null })
  const later = service.generate({ from: '2026-03-04' })
  assert.deepEqual([later.range.from, later.range.to], ['2026-03-04', '2026-03-08'])
  assert.equal(byFood(later.lines).flour.display, '8 tbsp')
  const next = service.generate({ from: '2026-03-09', to: '2026-03-15' })
  assert.equal(byFood(next.lines).flour.display, '16 tbsp')
  assert.throws(() => service.generate({ from: '2026-03-01', to: '2026-06-01' }), (error) => error.statusCode === 400)
  assert.throws(() => service.generate({ from: 'tomorrow' }), (error) => error.statusCode === 400 && /from/.test(error.message))
}))

test('covered lines come from the pantry, partial ones say what it has, staples never appear', () => withGroceries(({ service, pantryService }) => {
  pantryService.addItem({ food: 'flour', quantity: 1, unit: 'cup' })
  pantryService.addItem({ food: 'salt', staple: true })
  const egg = pantryService.addItem({ food: 'egg' }).item
  pantryService.addItem({ food: 'tomato', quantity: 5, unit: 'can' })
  const food = byFood(service.generate().lines)
  assert.deepEqual([food.flour.display, food.flour.pantry, food.flour.pantryHas], ['1 1/2 cups', false, '1 cup'])
  assert.equal(food.salt, undefined)
  assert.deepEqual([food.eggs.display, food.eggs.pantry, food.eggs.pantryHas, food.eggs.checked], ['5', true, null, false])
  assert.equal(food.tomatoes.pantry, true)
  assert.deepEqual([food.sugar.pantry, food.sugar.pantryHas], [false, null])
  assert.equal(egg.id > 0, true)
}))

test('need it takes the item out of the pantry and puts its lines on the list', () => withGroceries(({ service, pantryService }) => {
  pantryService.addItem({ food: 'egg' })
  const flour = pantryService.addItem({ food: 'flour', quantity: 1, unit: 'cup' }).item
  const food = byFood(service.generate().lines)
  const { lines } = service.needLine(food.eggs.id)
  const eggs = byFood(lines).eggs
  assert.deepEqual([eggs.pantry, eggs.checked, eggs.display], [false, false, '5'])
  assert.equal(pantryService.listItems().some((item) => item.food === 'egg'), false)
  // A line to buy cannot be needed; the other pantry item is untouched.
  assert.throws(() => service.needLine(food.sugar.id), (error) => error.statusCode === 400)
  assert.equal(pantryService.getItem(flour.id).quantity, 1)
  // Regenerating keeps it to buy: the pantry no longer has it.
  assert.equal(byFood(service.generate().lines).eggs.pantry, false)
}))

test('need it works when the pantry item is already gone', () => withGroceries(({ service, pantryService }) => {
  const egg = pantryService.addItem({ food: 'egg' }).item
  const line = byFood(service.generate().lines).eggs
  pantryService.removeItem(egg.id)
  assert.equal(byFood(service.needLine(line.id).lines).eggs.pantry, false)
}))

test('all good confirms the pantry lines, and checking one adds nothing to the pantry', () => withGroceries(({ service, pantryService }) => {
  pantryService.addItem({ food: 'egg', quantity: 1 })
  pantryService.addItem({ food: 'tomato' })
  const food = byFood(service.generate().lines)
  // One egg covers part: eggs stay to buy.
  assert.equal(food.eggs.pantry, false)
  service.updateLine(food.tomatoes.id, { checked: true })
  assert.equal(pantryService.listItems().find((item) => item.food === 'tomato').quantity, null)
  service.updateLine(food.tomatoes.id, { checked: false })
  assert.deepEqual(service.confirmPantry(), { confirmed: 1 })
  assert.deepEqual(service.confirmPantry(), { confirmed: 0 })
  const after = byFood(service.listLines().lines)
  assert.equal(after.tomatoes.checked, true)
  assert.equal(after.sugar.checked, false)
  // Regenerating keeps the check.
  assert.equal(byFood(service.generate().lines).tomatoes.checked, true)
}))

test('editing a pantry line makes it a line to buy; the export leaves pantry lines out', () => withGroceries(({ service, pantryService }) => {
  pantryService.addItem({ food: 'egg' })
  pantryService.addItem({ food: 'tomato' })
  const food = byFood(service.generate().lines)
  assert.doesNotMatch(service.exportText(), /egg|tomato/)
  const edited = service.updateLine(food.eggs.id, { text: '6 eggs' })
  assert.deepEqual([edited.pantry, edited.manual], [false, true])
  assert.match(service.exportText(), /6 eggs/)
  assert.doesNotMatch(service.exportText(), /tomato/)
}))

test('regenerating keeps checks and manual lines and never duplicates', () => withGroceries(({ service, profileService }) => {
  profileService.updateProfile({ addCheckedGroceriesToPantry: false })
  const first = byFood(service.generate().lines)
  service.updateLine(first.tomatoes.id, { checked: true })
  const manual = service.addLine({ text: '3 eggs' })
  assert.equal(manual.manual, true)
  service.addLine({ text: 'kitchen roll' })

  const again = service.generate().lines
  const food = byFood(again)
  assert.equal(food.tomatoes.checked, true)
  // The manual "3 eggs" replaces the generated eggs line.
  assert.equal(again.filter((line) => line.foodId === manual.foodId).length, 1)
  assert.equal(food.eggs.manual, true)
  assert.equal(food['kitchen roll'].manual, true)
  assert.equal(service.generate().lines.length, again.length)
}))

test('a checked line that went into the pantry is covered on regenerating', () => withGroceries(({ service }) => {
  const first = byFood(service.generate().lines)
  service.updateLine(first.tomatoes.id, { checked: true })
  const tomatoes = byFood(service.generate().lines).tomatoes
  assert.deepEqual([tomatoes.pantry, tomatoes.checked], [true, true])
}))

test('manual lines are parsed; unparsed text is kept', () => withGroceries(({ service }) => {
  const sauce = service.addLine({ text: '680 g marinara sauce' })
  assert.deepEqual([sauce.food, sauce.quantity, sauce.unit, sauce.display], ['marinara sauce', 680, 'g', '680 g'])
  assert.equal(sauce.text, '680 g marinara sauce')
  const free = service.addLine({ text: '  batteries  ' })
  assert.equal(free.text, 'batteries')
  assert.throws(() => service.addLine({ text: ' ' }), (error) => error.statusCode === 400 && /text/.test(error.message))
  assert.throws(() => service.addLine({}), (error) => error.statusCode === 400)
}))

test('editing a generated line makes it manual', () => withGroceries(({ service }) => {
  const flour = byFood(service.generate().lines).flour
  const edited = service.updateLine(flour.id, { quantity: 500, unit: 'g' })
  assert.equal(edited.manual, true)
  assert.equal(edited.display, '500 g')
  // The edited line has its own key now, so the volume line comes back.
  const lines = service.generate().lines.filter((line) => line.foodId === flour.foodId)
  assert.deepEqual(lines.map((line) => line.display).sort(), ['2 1/2 cups', '500 g'])
  const some = service.updateLine(edited.id, { quantity: null })
  assert.deepEqual([some.quantity, some.unit], [null, null])
  assert.throws(() => service.updateLine(edited.id, { unit: 'cup' }), (error) => /quantity/.test(error.message))
  assert.throws(() => service.updateLine(edited.id, { quantity: 0 }), (error) => /quantity/.test(error.message))
  assert.throws(() => service.updateLine(edited.id, { checked: 'yes' }), (error) => /checked/.test(error.message))
  assert.throws(() => service.updateLine(9999, {}), (error) => error.statusCode === 404)
}))

test('checking a line adds it to the pantry when the profile says so', () => withGroceries(({ service, pantryService, profileService }) => {
  pantryService.addItem({ food: 'flour', quantity: 1, unit: 'cup' })
  const food = byFood(service.generate().lines)
  service.updateLine(food.flour.id, { checked: true })
  const flour = () => pantryService.listItems({ q: 'flour' })[0]
  assert.equal(flour().quantity, 2.5)
  // Checking again or unchecking leaves the pantry alone.
  service.updateLine(food.flour.id, { checked: true })
  service.updateLine(food.flour.id, { checked: false })
  assert.equal(flour().quantity, 2.5)

  profileService.updateProfile({ addCheckedGroceriesToPantry: false })
  service.updateLine(food.sugar.id, { checked: true })
  assert.equal(pantryService.listItems({ q: 'sugar' }).length, 0)
}))

test('amounts follow the profile unit system', () => withGroceries(({ service, profileService }) => {
  service.generate()
  profileService.updateProfile({ unitSystem: 'metric' })
  const food = byFood(service.listLines().lines)
  assert.match(food.flour.display, / ml$/)
  assert.equal(food.tomatoes.display, '2 cans')
}))

test('lines are grouped by category, then food', () => withGroceries(({ service, ingredientService }) => {
  const lines = service.generate().lines
  const order = ingredientService.categories()
  for (let i = 1; i < lines.length; i++) {
    const a = lines[i - 1]
    const b = lines[i]
    const rank = order.indexOf(a.category) - order.indexOf(b.category)
    assert.ok(rank < 0 || (rank === 0 && a.food.localeCompare(b.food) <= 0))
  }
}))

test('clear checked and the text export', () => withGroceries(({ service }) => {
  const food = byFood(service.generate().lines)
  service.addLine({ text: 'batteries' })
  service.updateLine(food.sugar.id, { checked: true })
  const text = service.exportText()
  assert.match(text, /^- 2 1\/2 cups flour$/m)
  assert.match(text, /^- 5 eggs$/m)
  assert.match(text, /^- salt$/m)
  assert.match(text, /^- batteries$/m)
  assert.doesNotMatch(text, /sugar/)
  assert.match(text, /^Other\n/m)
  assert.deepEqual(service.clearChecked(), { removed: 1 })
  assert.equal(service.listLines().lines.some((line) => line.food === 'sugar'), false)
}))

test('clearing empties the list and forgets the range', () => withGroceries(({ service }) => {
  service.generate()
  service.addLine({ text: 'batteries' })
  const count = service.listLines().lines.length
  assert.deepEqual(service.clearAll(), { removed: count })
  assert.deepEqual(service.listLines(), { lines: [], range: null })
}))

test('the routes', () => withGroceries(async ({ routes }) => {
  const generated = await call(routes, 'POST', '/api/groceries/generate', {})
  assert.equal(generated.status, 200)
  const { lines } = JSON.parse(generated.res.body)
  assert.ok(lines.length > 0)

  const added = await call(routes, 'POST', '/api/groceries', { text: '2 lemons' })
  assert.equal(added.status, 201)
  const line = JSON.parse(added.res.body).line
  assert.equal(line.food, 'lemons')

  const patched = await call(routes, 'PATCH', `/api/groceries/${line.id}`, { checked: true })
  assert.equal(JSON.parse(patched.res.body).line.checked, true)

  const cleared = await call(routes, 'POST', '/api/groceries/clear-checked')
  assert.deepEqual(JSON.parse(cleared.res.body), { removed: 1 })
  assert.equal((await call(routes, 'GET', '/api/groceries/clear')).status, 405)

  const exported = await call(routes, 'GET', '/api/groceries/export.txt')
  assert.match(exported.res.headers['content-type'], /^text\/plain/)
  assert.match(exported.res.body, /flour/)

  const removed = await call(routes, 'DELETE', `/api/groceries/${lines[0].id}`)
  assert.equal(removed.status, 204)
  await assert.rejects(call(routes, 'DELETE', `/api/groceries/${lines[0].id}`), (error) => error.statusCode === 404)

  const listed = await call(routes, 'GET', '/api/groceries')
  assert.equal(JSON.parse(listed.res.body).lines.length, lines.length - 1)
  assert.equal((await call(routes, 'PUT', '/api/groceries')).status, 405)
  assert.equal((await call(routes, 'GET', '/api/groceries/generate')).status, 405)
  assert.equal((await call(routes, 'GET', '/api/grocery')).handled, false)
}))

test('the need and confirm-pantry routes', () => withGroceries(async ({ service, pantryService, routes }) => {
  pantryService.addItem({ food: 'egg' })
  pantryService.addItem({ food: 'tomato' })
  const food = byFood(service.generate().lines)
  const confirmed = await call(routes, 'POST', '/api/groceries/confirm-pantry', {})
  assert.deepEqual([confirmed.status, JSON.parse(confirmed.res.body)], [200, { confirmed: 2 }])
  const needed = await call(routes, 'POST', `/api/groceries/${food.eggs.id}/need`, {})
  assert.equal(needed.status, 200)
  assert.equal(byFood(JSON.parse(needed.res.body).lines).eggs.pantry, false)
  assert.equal((await call(routes, 'GET', `/api/groceries/${food.eggs.id}/need`)).status, 405)
  assert.equal((await call(routes, 'GET', '/api/groceries/confirm-pantry')).status, 405)
}))

test('the pantry covers a food under another name or a line offered instead', () => withGroceries(({ service, pantryService, recipeService, mealPlanService }) => {
  recipeService.createRecipe({
    name: 'Butter Chicken',
    servings: 4,
    ingredients: ['5 cloves garlic', '1 tsp ground turmeric', '1 can tomato sauce (or passata)', '1 tbsp ghee (or olive oil or butter)', '1 tsp ground ginger', '2 cups rice']
  })
  mealPlanService.createEntry({ date: '2026-03-05', slot: 'dinner', recipe: 'butter-chicken', servings: 4 })
  pantryService.addItem({ food: 'garlic clove' })
  pantryService.addItem({ food: 'turmeric', quantity: 400, unit: 'g' })
  pantryService.addItem({ food: 'Passata' })
  pantryService.addItem({ food: 'ginger' })
  const food = byFood(service.generate().lines)
  assert.equal(food.garlic.pantry, true)
  assert.equal(food['ground turmeric'].pantry, true)
  assert.equal(food['tomato sauce'].pantry, true)
  // Fresh ginger is not ground ginger; ghee's alternatives are not in.
  assert.equal(food['ground ginger'].pantry, false)
  assert.equal(food.ghee.pantry, false)
  assert.equal(food.rice.pantry, false)
}))
