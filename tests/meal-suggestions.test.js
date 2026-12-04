import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'

import { openDatabase } from '../src/server/db/connection.js'
import { createIngredientService } from '../src/server/ingredients/service.js'
import { createMealPlanRoutes } from '../src/server/meal-plan/routes.js'
import { createMealPlanService } from '../src/server/meal-plan/service.js'
import { createPantryService } from '../src/server/pantry/service.js'
import { createProfileService } from '../src/server/profile/service.js'
import { createRecipeService } from '../src/server/recipes/service.js'

// 2026-03-02 is a Monday.
const NOW = new Date('2026-03-02T10:00:00Z')
const WEEK = { from: '2026-03-02', to: '2026-03-08' }

async function withKitchen(run) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'platai-suggest-'))
  const db = openDatabase(path.join(directory, 'test.db'))
  try {
    const profileService = createProfileService(db, { now: () => NOW })
    const ingredientService = createIngredientService(db)
    const pantry = createPantryService(db, { ingredientService })
    const recipes = createRecipeService(db, { ingredientService, pantryService: pantry, today: () => profileService.today() })
    const service = createMealPlanService(db, { recipeService: recipes, profileService, pantryService: pantry })
    const add = (name, ingredients, fields = {}) => recipes.createRecipe({ name, servings: 2, category: 'main', ingredients, ...fields })
    return await run({ service, recipes, pantry, profileService, add, routes: createMealPlanRoutes(service) })
  } finally {
    db.close()
    fs.rmSync(directory, { recursive: true, force: true })
  }
}

const names = (result) => result.entries.map((entry) => entry.recipe.name)

test('the recipe the pantry can make comes first, with its reason', () => withKitchen(({ service, pantry, add }) => {
  add('Lentil Stew', ['1 cup lentils', '1 onion', '2 carrots'])
  add('Fish Tacos', ['300 g cod', '8 tortillas', '1 lime'])
  for (const food of ['lentils', 'onion', 'carrot']) pantry.addItem({ food })
  const result = service.suggest({ ...WEEK, slots: ['dinner'] })
  assert.equal(result.entries[0].date, '2026-03-02')
  assert.equal(result.entries[0].recipe.name, 'Lentil Stew')
  assert.ok(result.entries[0].reasons.includes('Everything is in the pantry'))
  assert.equal(result.entries[0].servings, 2)
}))

test('a recipe is suggested once; days left over are listed as unfilled', () => withKitchen(({ service, add }) => {
  add('A', ['rice'])
  add('B', ['pasta'])
  add('C', ['bread'])
  const result = service.suggest(WEEK)
  assert.deepEqual(result.slots, ['dinner'])
  assert.equal(new Set(names(result)).size, 3)
  assert.equal(result.entries.length, 3)
  assert.equal(result.unfilled.length, 4)
}))

test('favourites rise, recent cooks and long weekday cooks sink', () => withKitchen(({ service, recipes, add }) => {
  add('Plain', ['rice'])
  add('Loved', ['pasta'], { favourite: true })
  assert.equal(names(service.suggest({ from: '2026-03-02', to: '2026-03-02' }))[0], 'Loved')
  recipes.logCooked('loved', { date: '2026-03-01' })
  assert.equal(names(service.suggest({ from: '2026-03-02', to: '2026-03-02' }))[0], 'Plain')
}))

test('quick recipes go on weekdays and long ones on the weekend', () => withKitchen(({ service, add }) => {
  add('Roast', ['lamb'], { totalMinutes: 120 })
  add('Stir Fry', ['noodles'], { totalMinutes: 20 })
  for (let seed = 0; seed < 5; seed++) {
    const monday = service.suggest({ from: '2026-03-02', to: '2026-03-02', seed }).entries[0]
    assert.equal(monday.recipe.name, 'Stir Fry')
    assert.ok(monday.reasons.includes('Quick'))
  }
  const weekend = service.suggest({ from: '2026-03-07', to: '2026-03-08' })
  assert.equal(weekend.entries.length, 2)
}))

test('the same main protein is not on consecutive days when there is another choice', () => withKitchen(({ service, add }) => {
  add('Chicken Curry', ['500 g chicken', 'rice'], { favourite: true })
  add('Chicken Pie', ['500 g chicken', 'pastry'], { favourite: true })
  add('Beef Chili', ['500 g beef', 'beans'])
  const [first, second] = names(service.suggest({ from: '2026-03-02', to: '2026-03-03' }))
  assert.match(first, /Chicken/)
  assert.equal(second, 'Beef Chili')
}))

test('only empty slots from today on, and only recipes that fit the slot', () => withKitchen(({ service, add }) => {
  add('Pancakes', ['flour'], { category: 'breakfast' })
  add('Curry', ['rice'])
  add('Cookies', ['flour'], { category: 'baking' })
  service.createEntry({ date: '2026-03-03', slot: 'dinner', note: 'Eating out' })
  const result = service.suggest({ from: '2026-02-27', to: '2026-03-04', slots: ['dinner', 'breakfast'] })
  assert.deepEqual(result.slots, ['breakfast', 'dinner'])
  const places = result.entries.map((entry) => `${entry.date} ${entry.slot} ${entry.recipe.name}`)
  assert.deepEqual(places, ['2026-03-02 breakfast Pancakes', '2026-03-02 dinner Curry'])
  assert.ok(!result.unfilled.some((cell) => cell.date < '2026-03-02'))
  assert.ok(!result.unfilled.some((cell) => cell.date === '2026-03-03' && cell.slot === 'dinner'))
}))

test('the same seed repeats a suggestion and another seed changes it', () => withKitchen(({ service, add }) => {
  for (let i = 1; i <= 10; i++) add(`Dish ${i}`, [`food ${i}`])
  const once = names(service.suggest({ ...WEEK, seed: 0 }))
  assert.deepEqual(names(service.suggest({ ...WEEK, seed: 0 })), once)
  assert.notDeepEqual(names(service.suggest({ ...WEEK, seed: 1 })), once)
  const [entry] = service.suggest(WEEK).entries
  assert.ok(entry.alternatives.length > 0)
  assert.ok(!entry.alternatives.some((choice) => once.includes(choice.recipe.name)))
}))

test('suggest checks its input and writes nothing', () => withKitchen(({ service, add }) => {
  add('Curry', ['rice'])
  const bad = [{}, { ...WEEK, slots: [] }, { ...WEEK, slots: ['supper'] }, { ...WEEK, seed: -1 }, { ...WEEK, seed: 1.5 }]
  for (const input of bad) assert.throws(() => service.suggest(input), (error) => error.statusCode === 400)
  service.suggest(WEEK)
  assert.equal(service.listEntries(WEEK).entries.length, 0)
}))

test('accepted suggestions are added all together, or not at all', () => withKitchen(({ service, add }) => {
  add('Curry', ['rice'])
  add('Stew', ['beans'])
  const { entries } = service.addEntries({ entries: [
    { date: '2026-03-02', slot: 'dinner', recipe: 'curry', servings: 2 },
    { date: '2026-03-03', slot: 'dinner', recipe: 'stew' }
  ] })
  assert.equal(entries.length, 2)
  assert.throws(() => service.addEntries({ entries: [{ date: '2026-03-04', slot: 'dinner', recipe: 'curry' }, { date: '2026-03-05', slot: 'dinner', recipe: 'nope' }] }),
    (error) => error.statusCode === 400)
  assert.equal(service.listEntries(WEEK).entries.length, 2)
  for (const input of [{}, { entries: [] }, { entries: Array(101).fill({}) }]) {
    assert.throws(() => service.addEntries(input), (error) => error.statusCode === 400 && /entries/.test(error.message))
  }
}))

function request(method, body) {
  const req = Readable.from(body === undefined ? [] : [JSON.stringify(body)])
  return Object.assign(req, { method, headers: { 'content-type': 'application/json' } })
}

function response() {
  return { statusCode: 200, body: '', writeHead(status) { this.statusCode = status }, end(body = '') { this.body = body } }
}

test('the suggest and batch routes', () => withKitchen(async ({ routes, add }) => {
  add('Curry', ['rice'])
  const suggested = response()
  await routes.handle(request('POST', WEEK), suggested, new URL('http://platai.test/api/plan/suggest'))
  assert.equal(suggested.statusCode, 200)
  const [entry] = JSON.parse(suggested.body).entries
  const added = response()
  await routes.handle(request('POST', { entries: [{ date: entry.date, slot: entry.slot, recipe: entry.recipe.slug }] }), added, new URL('http://platai.test/api/plan/batch'))
  assert.equal(added.statusCode, 201)
  assert.equal(JSON.parse(added.body).entries[0].recipe.name, 'Curry')
  const wrong = response()
  await routes.handle(request('GET'), wrong, new URL('http://platai.test/api/plan/suggest'))
  assert.equal(wrong.statusCode, 405)
}))
