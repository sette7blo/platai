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
import { addDays, daysBetween, isDate, startOfWeek } from '../src/server/meal-plan/week.js'
import { createProfileService } from '../src/server/profile/service.js'
import { createRecipeService } from '../src/server/recipes/service.js'

// 2026-03-02 is a Monday. At 23:30 UTC it is already Tuesday in Auckland.
const NOW = new Date('2026-03-02T23:30:00Z')

async function withPlan(run, { now = NOW, profile = {} } = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'platai-plan-'))
  const db = openDatabase(path.join(directory, 'test.db'))
  try {
    const profileService = createProfileService(db, { now: () => now })
    profileService.updateProfile(profile)
    const recipeService = createRecipeService(db, { ingredientService: createIngredientService(db) })
    const service = createMealPlanService(db, { recipeService, profileService })
    const soup = recipeService.createRecipe({ name: 'Soup', servings: 4 })
    const pie = recipeService.createRecipe({ name: 'Pie', servings: 6 })
    return await run({ db, service, recipeService, profileService, soup, pie, routes: createMealPlanRoutes(service) })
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
  return {
    statusCode: 200,
    body: '',
    writeHead(status) { this.statusCode = status },
    end(body = '') { this.body = body }
  }
}

async function call(routes, method, pathname, body) {
  const res = response()
  const handled = await routes.handle(request(method, body), res, new URL(`http://platai.test${pathname}`))
  return { handled, status: res.statusCode, body: res.body ? JSON.parse(res.body) : null }
}

function rejects(fn, status, pattern) {
  assert.throws(fn, (error) => {
    assert.equal(error.statusCode, status)
    if (pattern) assert.match(error.message, pattern)
    return true
  })
}

test('week arithmetic works on calendar dates', () => {
  assert.equal(isDate('2024-02-29'), true)
  assert.equal(isDate('2026-02-29'), false)
  assert.equal(isDate('2026-3-1'), false)
  assert.equal(addDays('2026-12-30', 3), '2027-01-02')
  assert.equal(daysBetween('2026-03-01', '2026-02-27'), -2)
  assert.equal(startOfWeek('2026-03-01', 'monday'), '2026-02-23')
  assert.equal(startOfWeek('2026-03-01', 'sunday'), '2026-03-01')
  assert.equal(startOfWeek('2027-01-01', 'monday'), '2026-12-28')
})

test('the default range is the current week in the profile time zone', async () => {
  await withPlan(({ service }) => {
    assert.deepEqual(service.listEntries(), { from: '2026-03-02', to: '2026-03-08', entries: [] })
  }, { profile: { timeZone: 'UTC' } })
  // Tuesday 3 March in Auckland; a Sunday week start goes back to 1 March.
  await withPlan(({ service }) => {
    const { from, to } = service.listEntries()
    assert.deepEqual({ from, to }, { from: '2026-03-01', to: '2026-03-07' })
  }, { profile: { timeZone: 'Pacific/Auckland', weekStart: 'sunday' } })
})

test('entries are created with defaults and sorted by date, slot order and position', () => withPlan(({ service }) => {
  const dinner = service.createEntry({ date: '2026-03-03', slot: 'dinner', recipe: 'soup' })
  assert.equal(dinner.servings, 2)
  assert.deepEqual(dinner.recipe, { slug: 'soup', name: 'Soup', image: null, totalMinutes: null, servings: 4, archived: false })
  service.createEntry({ date: '2026-03-03', slot: 'breakfast', note: '  Out   for coffee ' })
  service.createEntry({ date: '2026-03-03', slot: 'dinner', recipe: 'pie', servings: 3, note: 'half batch' })
  service.createEntry({ date: '2026-03-02', slot: 'snack', note: 'Fruit' })

  const { entries } = service.listEntries({ from: '2026-03-02', to: '2026-03-03' })
  assert.deepEqual(entries.map((entry) => [entry.date, entry.slot, entry.recipe?.slug ?? entry.note, entry.position]), [
    ['2026-03-02', 'snack', 'Fruit', 0],
    ['2026-03-03', 'breakfast', 'Out for coffee', 0],
    ['2026-03-03', 'dinner', 'soup', 0],
    ['2026-03-03', 'dinner', 'pie', 1]
  ])
  assert.equal(entries[3].note, 'half batch')
}))

test('entries in a slot removed from the profile still list, after the known slots', () => withPlan(({ service, profileService }) => {
  profileService.updateProfile({ mealSlots: [...profileService.getMealSlots(), { key: 'supper', label: 'Supper' }] })
  service.createEntry({ date: '2026-03-03', slot: 'supper', note: 'Toast' })
  service.createEntry({ date: '2026-03-03', slot: 'breakfast', note: 'Eggs' })
  profileService.updateProfile({ mealSlots: profileService.getMealSlots().filter((slot) => slot.key !== 'supper') })
  const { entries } = service.listEntries({ from: '2026-03-03', to: '2026-03-03' })
  assert.deepEqual(entries.map((entry) => entry.slot), ['breakfast', 'supper'])
  rejects(() => service.createEntry({ date: '2026-03-03', slot: 'supper', note: 'x' }), 400, /slot/)
}))

test('moving puts an entry last in its new slot, and copying keeps the original', () => withPlan(({ service }) => {
  const first = service.createEntry({ date: '2026-03-04', slot: 'lunch', note: 'Leftovers' })
  service.createEntry({ date: '2026-03-04', slot: 'dinner', recipe: 'pie' })
  const moved = service.updateEntry(first.id, { slot: 'dinner' })
  assert.equal(moved.position, 1)
  const copy = service.copyEntry(moved.id, { date: '2026-03-05', slot: 'lunch' })
  assert.notEqual(copy.id, moved.id)
  assert.equal(copy.note, 'Leftovers')
  assert.equal(service.getEntry(first.id).date, '2026-03-04')

  const planned = service.createEntry({ date: '2026-03-06', slot: 'dinner', recipe: 'soup', servings: 5 })
  const copied = service.copyEntry(planned.id, { date: '2026-03-07', slot: 'dinner' })
  assert.equal(copied.servings, 5)
  assert.equal(copied.recipe.slug, 'soup')
}))

test('updates are validated and the recipe cannot change', () => withPlan(({ service }) => {
  const note = service.createEntry({ date: '2026-03-04', slot: 'lunch', note: 'Leftovers' })
  const meal = service.createEntry({ date: '2026-03-04', slot: 'dinner', recipe: 'pie' })
  rejects(() => service.updateEntry(meal.id, { recipe: 'soup' }), 400, /cannot be changed/)
  rejects(() => service.updateEntry(note.id, { servings: 2 }), 400, /servings/)
  rejects(() => service.updateEntry(note.id, { note: ' ' }), 400, /note/)
  assert.equal(service.updateEntry(meal.id, { note: '' }).note, null)
  assert.equal(service.updateEntry(meal.id, { servings: 2.5 }).servings, 2.5)
  rejects(() => service.updateEntry(999, { note: 'x' }), 404)
}))

test('input is validated with the field named', () => withPlan(({ service, recipeService }) => {
  rejects(() => service.createEntry({ date: '2026-02-30', slot: 'dinner', note: 'x' }), 400, /date/)
  rejects(() => service.createEntry({ date: '2026-03-04', slot: 'elevenses', note: 'x' }), 400, /slot/)
  rejects(() => service.createEntry({ date: '2026-03-04', slot: 'dinner' }), 400, /recipe or a note/)
  rejects(() => service.createEntry({ date: '2026-03-04', slot: 'dinner', recipe: 'soup', servings: 0 }), 400, /servings/)
  rejects(() => service.createEntry({ date: '2026-03-04', slot: 'dinner', note: 'x'.repeat(201) }), 400, /note/)
  rejects(() => service.createEntry({ date: '2026-03-04', slot: 'dinner', recipe: 'cake' }), 400, /does not exist/)
  recipeService.updateRecipe('pie', { archived: true })
  rejects(() => service.createEntry({ date: '2026-03-04', slot: 'dinner', recipe: 'pie' }), 400, /archived/)
  rejects(() => service.listEntries({ from: '2026-03-08', to: '2026-03-01' }), 400, /before/)
  rejects(() => service.listEntries({ from: '2026-01-01', to: '2026-03-04' }), 400, /62 days/)
  rejects(() => service.listEntries({ from: '2026-03-01' }), 400, /to/)
}))

test('a planned recipe cannot be deleted, but can be archived and keeps its entries', () => withPlan(({ service, recipeService }) => {
  const entry = service.createEntry({ date: '2026-03-04', slot: 'dinner', recipe: 'soup' })
  rejects(() => recipeService.deleteRecipe('soup'), 409, /Archive it instead/)
  recipeService.updateRecipe('soup', { archived: true })
  assert.equal(service.getEntry(entry.id).recipe.archived, true)
  rejects(() => service.copyEntry(entry.id, { date: '2026-03-05', slot: 'dinner' }), 400, /archived/)

  service.deleteEntry(entry.id)
  recipeService.deleteRecipe('soup')
  recipeService.deleteRecipe('pie')
}))

test('clearing removes only the range', () => withPlan(({ service }) => {
  service.createEntry({ date: '2026-03-01', slot: 'dinner', note: 'before' })
  service.createEntry({ date: '2026-03-02', slot: 'dinner', recipe: 'soup' })
  service.createEntry({ date: '2026-03-08', slot: 'dinner', note: 'last day' })
  service.createEntry({ date: '2026-03-09', slot: 'dinner', note: 'after' })
  assert.deepEqual(service.clearRange({ from: '2026-03-02', to: '2026-03-08' }), { removed: 2 })
  const { entries } = service.listEntries({ from: '2026-03-01', to: '2026-03-09' })
  assert.deepEqual(entries.map((entry) => entry.note), ['before', 'after'])
}))

test('today lists the day in the profile time zone, or the next planned day', async () => {
  await withPlan(({ service }) => {
    service.createEntry({ date: '2026-03-03', slot: 'lunch', note: 'Tuesday lunch' })
    const today = service.getToday()
    assert.equal(today.date, '2026-03-03')
    assert.deepEqual(today.entries.map((entry) => entry.note), ['Tuesday lunch'])
    assert.equal(today.next, null)
  }, { profile: { timeZone: 'Pacific/Auckland' } })

  await withPlan(({ service }) => {
    assert.deepEqual(service.getToday(), { date: '2026-03-02', entries: [], next: null })
    service.createEntry({ date: '2026-03-20', slot: 'dinner', note: 'too far' })
    service.createEntry({ date: '2026-03-05', slot: 'dinner', recipe: 'pie' })
    const today = service.getToday()
    assert.equal(today.next.date, '2026-03-05')
    assert.equal(today.next.entries[0].recipe.slug, 'pie')
  }, { profile: { timeZone: 'UTC' } })
})

test('routes serve every plan endpoint', () => withPlan(async ({ routes }) => {
  const created = await call(routes, 'POST', '/api/plan', { date: '2026-03-03', slot: 'dinner', recipe: 'soup' })
  assert.equal(created.status, 201)
  const id = created.body.entry.id

  const listed = await call(routes, 'GET', '/api/plan?from=2026-03-01&to=2026-03-07')
  assert.equal(listed.body.entries.length, 1)
  assert.equal((await call(routes, 'GET', `/api/plan/${id}`)).body.entry.id, id)
  assert.equal((await call(routes, 'PATCH', `/api/plan/${id}`, { date: '2026-03-04' })).body.entry.date, '2026-03-04')

  const copied = await call(routes, 'POST', `/api/plan/${id}/copy`, { date: '2026-03-05', slot: 'lunch' })
  assert.equal(copied.status, 201)
  assert.equal((await call(routes, 'DELETE', `/api/plan/${copied.body.entry.id}`)).status, 204)

  assert.equal((await call(routes, 'GET', '/api/today')).body.date, '2026-03-02')
  assert.deepEqual((await call(routes, 'POST', '/api/plan/clear', { from: '2026-03-01', to: '2026-03-07' })).body, { removed: 1 })
  assert.equal((await call(routes, 'PUT', '/api/plan')).status, 405)
  assert.equal((await call(routes, 'GET', '/api/recipes')).handled, false)
}, { profile: { timeZone: 'UTC' } }))
