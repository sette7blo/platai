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
import { createRecipeService } from '../src/server/recipes/service.js'

async function withPlan(run) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'platai-templates-'))
  const db = openDatabase(path.join(directory, 'test.db'))
  try {
    const profileService = createProfileService(db, { now: () => new Date('2026-03-02T12:00:00Z') })
    const recipeService = createRecipeService(db, { ingredientService: createIngredientService(db) })
    const service = createMealPlanService(db, { recipeService, profileService })
    recipeService.createRecipe({ name: 'Soup' })
    recipeService.createRecipe({ name: 'Pie' })
    return await run({ db, service, recipeService, profileService, routes: createMealPlanRoutes(service) })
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

const week = (service, from, to) => service.listEntries({ from, to }).entries
  .map((entry) => [entry.date, entry.slot, entry.recipe?.slug ?? entry.note, entry.servings])

// Monday 2 March: soup on Monday, pie and a note on Wednesday; Sunday 8 March: a note.
function planWeek(service) {
  service.createEntry({ date: '2026-03-02', slot: 'dinner', recipe: 'soup', servings: 3 })
  service.createEntry({ date: '2026-03-04', slot: 'dinner', recipe: 'pie' })
  service.createEntry({ date: '2026-03-04', slot: 'dinner', note: 'salad on the side' })
  service.createEntry({ date: '2026-03-08', slot: 'lunch', note: 'Out' })
  service.createEntry({ date: '2026-03-09', slot: 'lunch', note: 'next week, not saved' })
}

test('a week is saved with days counted from its first day', () => withPlan(({ service }) => {
  planWeek(service)
  const template = service.saveTemplate({ name: '  Usual   week ', from: '2026-03-02' })
  assert.equal(template.name, 'Usual week')
  assert.deepEqual(template.entries.map((entry) => [entry.day, entry.slot, entry.recipe?.slug ?? entry.note, entry.position]), [
    [0, 'dinner', 'soup', 0],
    [2, 'dinner', 'pie', 0],
    [2, 'dinner', 'salad on the side', 1],
    [6, 'lunch', 'Out', 0]
  ])
  assert.deepEqual(service.listTemplates().templates.map((item) => [item.name, item.entryCount]), [['Usual week', 4]])
}))

test('applying adds after existing entries, to a week with a different start day', () => withPlan(({ service }) => {
  planWeek(service)
  const template = service.saveTemplate({ name: 'Usual', from: '2026-03-02' })
  service.createEntry({ date: '2026-03-17', slot: 'dinner', note: 'Already planned' })

  // A Sunday-started week: day 0 is Sunday 15 March.
  assert.deepEqual(service.applyTemplate(template.id, { from: '2026-03-15' }), { added: 4, skipped: [] })
  assert.deepEqual(week(service, '2026-03-15', '2026-03-21'), [
    ['2026-03-15', 'dinner', 'soup', 3],
    ['2026-03-17', 'dinner', 'Already planned', null],
    ['2026-03-17', 'dinner', 'pie', 2],
    ['2026-03-17', 'dinner', 'salad on the side', null],
    ['2026-03-21', 'lunch', 'Out', null]
  ])
  assert.equal(service.getTemplate(template.id).entries.length, 4)
}))

test('replace clears the seven days first and nothing outside them', () => withPlan(({ service }) => {
  planWeek(service)
  const template = service.saveTemplate({ name: 'Usual', from: '2026-03-02' })
  service.createEntry({ date: '2026-03-10', slot: 'dinner', note: 'Old plan' })
  service.createEntry({ date: '2026-03-16', slot: 'dinner', note: 'Next Monday stays' })
  assert.equal(service.applyTemplate(template.id, { from: '2026-03-09', replace: true }).added, 4)
  const notes = week(service, '2026-03-09', '2026-03-16').map((entry) => entry[2])
  assert.deepEqual(notes, ['soup', 'pie', 'salad on the side', 'Out', 'Next Monday stays'])
}))

test('archived recipes and removed slots are skipped and reported', () => withPlan(({ service, recipeService, profileService }) => {
  planWeek(service)
  const template = service.saveTemplate({ name: 'Usual', from: '2026-03-02' })
  recipeService.updateRecipe('pie', { archived: true })
  profileService.updateProfile({ mealSlots: profileService.getMealSlots().filter((slot) => slot.key !== 'lunch') })
  const result = service.applyTemplate(template.id, { from: '2026-03-09' })
  assert.equal(result.added, 2)
  assert.deepEqual(result.skipped, [
    { date: '2026-03-11', slot: 'dinner', recipe: 'pie', note: null, reason: 'archived' },
    { date: '2026-03-15', slot: 'lunch', recipe: null, note: 'Out', reason: 'slot' }
  ])
}))

test('deleting a recipe removes it from templates without blocking', () => withPlan(({ service, recipeService }) => {
  service.createEntry({ date: '2026-03-02', slot: 'dinner', recipe: 'pie' })
  service.createEntry({ date: '2026-03-03', slot: 'dinner', recipe: 'soup' })
  const template = service.saveTemplate({ name: 'Usual', from: '2026-03-02' })
  service.clearRange({ from: '2026-03-02', to: '2026-03-08' })
  recipeService.deleteRecipe('pie')
  assert.deepEqual(service.getTemplate(template.id).entries.map((entry) => entry.recipe.slug), ['soup'])
}))

test('names are required, limited and unique ignoring case', () => withPlan(({ service }) => {
  planWeek(service)
  const usual = service.saveTemplate({ name: 'Usual', from: '2026-03-02' })
  const other = service.saveTemplate({ name: 'Other', from: '2026-03-02' })
  rejects(() => service.saveTemplate({ name: 'usual', from: '2026-03-02' }), 409, /already exists/)
  rejects(() => service.saveTemplate({ name: ' ', from: '2026-03-02' }), 400, /name/)
  rejects(() => service.saveTemplate({ name: 'x'.repeat(81), from: '2026-03-02' }), 400, /80/)
  rejects(() => service.saveTemplate({ name: 'Empty', from: '2026-04-06' }), 400, /no entries/)
  rejects(() => service.renameTemplate(other.id, { name: 'USUAL' }), 409)
  assert.equal(service.renameTemplate(usual.id, { name: 'usual' }).name, 'usual')
  rejects(() => service.applyTemplate(usual.id, { from: '2026-03-09', replace: 'yes' }), 400, /replace/)
  rejects(() => service.getTemplate(999), 404)
}))

test('routes serve every template endpoint', () => withPlan(async ({ service, routes }) => {
  planWeek(service)
  async function call(method, pathname, body) {
    const req = Object.assign(Readable.from(body === undefined ? [] : [JSON.stringify(body)]), { method, headers: { 'content-type': 'application/json' } })
    const res = { statusCode: 200, body: '', writeHead(status) { this.statusCode = status }, end(text = '') { this.body = text } }
    await routes.handle(req, res, new URL(`http://platai.test${pathname}`))
    return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null }
  }
  const saved = await call('POST', '/api/plan/templates', { name: 'Usual', from: '2026-03-02' })
  assert.equal(saved.status, 201)
  const id = saved.body.template.id
  assert.equal((await call('GET', '/api/plan/templates')).body.templates.length, 1)
  assert.equal((await call('GET', `/api/plan/templates/${id}`)).body.template.entries.length, 4)
  assert.equal((await call('PATCH', `/api/plan/templates/${id}`, { name: 'Weekday' })).body.template.name, 'Weekday')
  assert.equal((await call('POST', `/api/plan/templates/${id}/apply`, { from: '2026-03-16' })).body.added, 4)
  assert.equal((await call('DELETE', `/api/plan/templates/${id}`)).status, 204)
  await assert.rejects(call('GET', `/api/plan/templates/${id}`), { statusCode: 404 })
}))
