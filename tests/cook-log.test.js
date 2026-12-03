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
import { createProfileService } from '../src/server/profile/service.js'
import { createRecipeRoutes } from '../src/server/recipes/routes.js'
import { createRecipeService } from '../src/server/recipes/service.js'

// 23:30 UTC on Monday 2 March is already Tuesday 3 March in Auckland.
const NOW = new Date('2026-03-02T23:30:00Z')

async function withLog(run, timeZone = 'Pacific/Auckland') {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'platai-cook-log-'))
  const db = openDatabase(path.join(directory, 'test.db'))
  try {
    const profileService = createProfileService(db, { now: () => NOW })
    profileService.updateProfile({ timeZone })
    const recipeService = createRecipeService(db, {
      ingredientService: createIngredientService(db),
      today: () => profileService.today()
    })
    const planService = createMealPlanService(db, { recipeService, profileService })
    for (const name of ['Soup', 'Pie', 'Stew', 'Bread']) recipeService.createRecipe({ name, servings: 4 })
    return await run({
      db,
      recipes: recipeService,
      plan: planService,
      recipeRoutes: createRecipeRoutes(recipeService),
      planRoutes: createMealPlanRoutes(planService)
    })
  } finally {
    db.close()
    fs.rmSync(directory, { recursive: true, force: true })
  }
}

function rejects(fn, status, pattern) {
  assert.throws(fn, (error) => {
    assert.equal(error.statusCode, status)
    if (pattern) assert.match(error.message, pattern)
    return true
  })
}

async function call(routes, method, pathname, body) {
  const req = Object.assign(Readable.from(body === undefined ? [] : [JSON.stringify(body)]), { method, headers: { 'content-type': 'application/json' } })
  const res = { statusCode: 200, body: '', writeHead(status) { this.statusCode = status }, end(text = '') { this.body = text } }
  const handled = await routes.handle(req, res, new URL(`http://platai.test${pathname}`))
  return { handled, status: res.statusCode, body: res.body ? JSON.parse(res.body) : null }
}

test('a recipe marked cooked defaults to today in the profile time zone and its own servings', () => withLog(({ recipes }) => {
  const entry = recipes.logCooked('soup')
  assert.equal(entry.date, '2026-03-03')
  assert.equal(entry.servings, 4)
  assert.deepEqual(entry.recipe, { slug: 'soup', name: 'Soup', image: null, archived: false })

  const rated = recipes.logCooked('soup', { date: '2026-02-20', servings: 2, note: ' Extra chilli ', rating: 4 })
  assert.deepEqual([rated.date, rated.servings, rated.note, rated.rating], ['2026-02-20', 2, 'Extra chilli', 4])
  assert.equal(recipes.getRecipe('soup').rating, 4)
  assert.equal(recipes.getRecipe('soup').cookCount, 2)
  assert.equal(recipes.getRecipe('soup').lastCooked, '2026-03-03')
}))

test('cooked input is validated', () => withLog(({ recipes }) => {
  rejects(() => recipes.logCooked('soup', { date: '2026-03-04' }), 400, /future/)
  rejects(() => recipes.logCooked('soup', { date: '2026-02-30' }), 400, /date/)
  rejects(() => recipes.logCooked('soup', { servings: 0 }), 400, /servings/)
  rejects(() => recipes.logCooked('soup', { rating: 6 }), 400, /rating/)
  rejects(() => recipes.logCooked('soup', { note: 'x'.repeat(501) }), 400, /note/)
  rejects(() => recipes.logCooked('cake'), 404)
  assert.equal(recipes.listCookLog().total, 0)
}))

test('the log lists newest first with filters, and entries can be deleted', () => withLog(({ recipes }) => {
  recipes.logCooked('soup', { date: '2026-02-01' })
  recipes.logCooked('pie', { date: '2026-02-10' })
  const last = recipes.logCooked('soup', { date: '2026-02-20' })
  assert.deepEqual(recipes.listCookLog().entries.map((entry) => entry.date), ['2026-02-20', '2026-02-10', '2026-02-01'])
  assert.equal(recipes.listCookLog({ recipe: 'soup' }).total, 2)
  assert.deepEqual(recipes.listCookLog({ from: '2026-02-05', to: '2026-02-15' }).entries.map((entry) => entry.recipe.slug), ['pie'])
  assert.equal(recipes.listCookLog({ limit: '1', offset: '1' }).entries[0].date, '2026-02-10')
  rejects(() => recipes.listCookLog({ limit: '0' }), 400, /limit/)
  recipes.deleteCookLogEntry(last.id)
  assert.equal(recipes.listCookLog().total, 2)
  rejects(() => recipes.deleteCookLogEntry(last.id), 404)
}))

test('a plan entry marked cooked is logged on its date and linked', () => withLog(({ recipes, plan }) => {
  const entry = plan.createEntry({ date: '2026-03-01', slot: 'dinner', recipe: 'stew', servings: 3 })
  const result = plan.markCooked(entry.id, { rating: 5 })
  assert.equal(result.entry.cooked, true)
  assert.deepEqual([result.cookLog.date, result.cookLog.servings, result.cookLog.rating], ['2026-03-01', 3, 5])
  rejects(() => plan.markCooked(entry.id, {}), 409, /already/)

  // An entry still ahead is logged as cooked today.
  const ahead = plan.createEntry({ date: '2026-03-06', slot: 'dinner', recipe: 'pie' })
  assert.equal(plan.markCooked(ahead.id, {}).cookLog.date, '2026-03-03')

  const note = plan.createEntry({ date: '2026-03-01', slot: 'lunch', note: 'Out' })
  rejects(() => plan.markCooked(note.id, {}), 400, /note/)

  recipes.deleteCookLogEntry(result.cookLog.id)
  assert.equal(plan.getEntry(entry.id).cooked, false)
  assert.equal(plan.getToday().entries.length, 0)
}))

test('a failed cook log write leaves the plan entry unlinked', () => withLog(({ plan }) => {
  const entry = plan.createEntry({ date: '2026-03-01', slot: 'dinner', recipe: 'stew' })
  rejects(() => plan.markCooked(entry.id, { rating: 9 }), 400, /rating/)
  assert.equal(plan.getEntry(entry.id).cooked, false)
}))

test('a recipe with cook log entries cannot be deleted, but can be archived', () => withLog(({ recipes }) => {
  recipes.logCooked('bread')
  rejects(() => recipes.deleteRecipe('bread'), 409, /cook log/)
  assert.equal(recipes.updateRecipe('bread', { archived: true }).archived, true)
  recipes.deleteRecipe('soup')
}))

test('the library sorts by recently and most cooked, never-cooked last', () => withLog(({ recipes }) => {
  recipes.logCooked('soup', { date: '2026-01-05' })
  recipes.logCooked('soup', { date: '2026-01-06' })
  recipes.logCooked('soup', { date: '2026-01-07' })
  recipes.logCooked('pie', { date: '2026-02-01' })
  recipes.logCooked('stew', { date: '2026-01-20' })
  recipes.logCooked('stew', { date: '2026-01-21' })
  const order = (sort) => recipes.listRecipes({ sort }).recipes.map((recipe) => recipe.slug)
  assert.deepEqual(order('recent'), ['pie', 'stew', 'soup', 'bread'])
  assert.deepEqual(order('most'), ['soup', 'stew', 'pie', 'bread'])
  // A tie on count falls back to the most recent.
  recipes.logCooked('pie', { date: '2026-01-01' })
  assert.deepEqual(order('most'), ['soup', 'pie', 'stew', 'bread'])
  const bread = recipes.listRecipes({ sort: 'recent' }).recipes.at(-1)
  assert.deepEqual([bread.lastCooked, bread.cookCount], [null, 0])
  rejects(() => recipes.listRecipes({ sort: 'cooked' }), 400, /sort/)
}))

test('routes serve the cook log and the plan cooked action', () => withLog(async ({ recipeRoutes, planRoutes, plan }) => {
  const logged = await call(recipeRoutes, 'POST', '/api/recipes/soup/cooked', { note: 'Good' })
  assert.equal(logged.status, 201)
  assert.equal(logged.body.entry.note, 'Good')
  assert.equal((await call(recipeRoutes, 'GET', '/api/cook-log?recipe=soup')).body.total, 1)
  assert.equal((await call(recipeRoutes, 'DELETE', `/api/cook-log/${logged.body.entry.id}`)).status, 204)
  assert.equal((await call(recipeRoutes, 'GET', '/api/cook-log/1')).status, 405)

  const entry = plan.createEntry({ date: '2026-03-03', slot: 'dinner', recipe: 'pie' })
  const cooked = await call(planRoutes, 'POST', `/api/plan/${entry.id}/cooked`, {})
  assert.equal(cooked.status, 201)
  assert.equal(cooked.body.entry.cooked, true)
  assert.equal((await call(planRoutes, 'GET', '/api/today')).body.entries[0].cooked, true)
}))
