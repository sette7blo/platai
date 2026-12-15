import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'

import { openDatabase } from '../src/server/db/connection.js'
import { createIngredientService } from '../src/server/ingredients/service.js'
import { createPantryService } from '../src/server/pantry/service.js'
import { createPantryRoutes } from '../src/server/pantry/routes.js'

async function withPantry(run) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'platai-pantry-'))
  const db = openDatabase(path.join(directory, 'test.db'))
  try {
    const ingredientService = createIngredientService(db)
    const service = createPantryService(db, { ingredientService })
    return await run({ db, service, ingredientService, routes: createPantryRoutes(service) })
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
    setHeader() {},
    writeHead(status) { this.statusCode = status },
    end(body = '') { this.body = body }
  }
}

const url = (pathname) => new URL(`http://platai.test${pathname}`)

function rejects(run, field) {
  assert.throws(run, (error) => {
    assert.equal(error.statusCode, 400)
    assert.match(error.message, new RegExp(field))
    return true
  })
}

test('the migration adds pantry_items with one item per food', () => withPantry(({ db, ingredientService }) => {
  const columns = db.prepare('PRAGMA table_info(pantry_items)').all().map((column) => column.name)
  assert.deepEqual(columns, ['id', 'food_id', 'quantity', 'unit', 'note', 'staple', 'created_at', 'updated_at'])
  const food = ingredientService.findOrCreateFood('flour')
  db.prepare('INSERT INTO pantry_items (food_id) VALUES (?)').run(food.id)
  assert.throws(() => db.prepare('INSERT INTO pantry_items (food_id) VALUES (?)').run(food.id), /UNIQUE/)
  assert.throws(() => db.prepare('DELETE FROM foods WHERE id = ?').run(food.id), /FOREIGN KEY/)
}))

test('text is parsed like an ingredient line and stock of one food is summed', () => withPantry(({ service }) => {
  const first = service.addItem({ text: '2 kg flour' })
  assert.equal(first.created, true)
  assert.equal(first.item.food, 'flour')
  assert.equal(first.item.quantity, 2)
  assert.equal(first.item.unit, 'kg')
  assert.equal(first.item.staple, false)

  const second = service.addItem({ text: '500 g Flour' })
  assert.equal(second.created, false)
  assert.equal(second.item.id, first.item.id)
  assert.equal(second.item.quantity, 2.5)
  assert.equal(second.item.unit, 'kg')
  assert.equal(service.listItems().length, 1)
}))

test('a structured addition finds or creates the food and keeps note and staple', () => withPantry(({ service }) => {
  const { item, created } = service.addItem({ food: 'Sea salt', staple: true, note: ' top shelf ' })
  assert.equal(created, true)
  assert.equal(item.food, 'Sea salt')
  assert.equal(item.staple, true)
  assert.equal(item.note, 'top shelf')
  assert.equal(item.quantity, null)
  assert.equal(item.unit, null)

  const eggs = service.addItem({ food: 'eggs', quantity: 6 })
  assert.equal(eggs.item.food, 'egg')
  assert.equal(eggs.item.unit, null)
  assert.equal(service.addItem({ text: '2 large eggs' }).item.quantity, 8)
  assert.equal(service.addItem({ food: 'milk', quantity: 1, unit: 'Liters' }).item.unit, 'l')
}))

test('addStock merges amounts or falls back to have some', () => withPantry(({ service, ingredientService }) => {
  const rice = ingredientService.findOrCreateFood('rice')
  assert.equal(service.addStock({ foodId: rice.id, quantity: 1, unit: 'cup' }).created, true)
  assert.equal(service.addStock({ foodId: rice.id, quantity: 1, unit: 'cup' }).item.quantity, 2)
  // Volume onto volume converts into the item's unit.
  assert.ok(Math.abs(service.addStock({ foodId: rice.id, quantity: 8, unit: 'tbsp' }).item.quantity - 2.5) < 1e-6)
  // Mass onto volume: the total is unknown.
  const mixed = service.addStock({ foodId: rice.id, quantity: 100, unit: 'g' }).item
  assert.deepEqual([mixed.quantity, mixed.unit], [null, null])
  // Once "have some", it stays that way.
  const still = service.addStock({ foodId: rice.id, quantity: 1, unit: 'cup' }).item
  assert.deepEqual([still.quantity, still.unit], [null, null])

  const oil = ingredientService.findOrCreateFood('olive oil')
  service.addStock({ foodId: oil.id, quantity: 500, unit: 'ml' })
  const vague = service.addStock({ foodId: oil.id }).item
  assert.deepEqual([vague.quantity, vague.unit], [null, null])

  const garlic = ingredientService.findOrCreateFood('garlic')
  service.addStock({ foodId: garlic.id, quantity: 3, unit: 'clove' })
  const head = service.addStock({ foodId: garlic.id, quantity: 1, unit: 'head' }).item
  assert.deepEqual([head.quantity, head.unit], [null, null])

  const pepper = ingredientService.findOrCreateFood('pepper')
  service.addStock({ foodId: pepper.id, quantity: 1, unit: 'pinch' })
  assert.equal(service.addStock({ foodId: pepper.id, quantity: 1, unit: 'pinch' }).item.quantity, null)

  const sugar = ingredientService.findOrCreateFood('sugar')
  service.addStock({ foodId: sugar.id, quantity: 99999, unit: 'g' })
  assert.equal(service.addStock({ foodId: sugar.id, quantity: 5, unit: 'g' }).item.quantity, 100000)

  // A staple stays a staple and keeps its note.
  const salt = service.addItem({ food: 'salt', staple: true, note: 'coarse' }).item
  const again = service.addStock({ foodId: salt.foodId, quantity: 1, unit: 'kg' }).item
  assert.equal(again.staple, true)
  assert.equal(again.note, 'coarse')

  assert.throws(() => service.addStock({ foodId: 9999 }), (error) => error.statusCode === 404)
}))

test('stock joins the item under another name for the same thing', () => withPantry(async ({ service, ingredientService, routes }) => {
  const clove = service.addItem({ food: 'garlic clove', quantity: 3 }).item
  const cumin = service.addItem({ food: 'ground cumin' }).item

  const garlic = ingredientService.findOrCreateFood('garlic')
  const joined = service.addStock({ foodId: garlic.id, quantity: 2 })
  assert.equal(joined.created, false)
  assert.deepEqual([joined.item.id, joined.item.food, joined.item.quantity], [clove.id, 'garlic clove', 5])

  const added = response()
  await routes.handle(request('POST', { text: 'cumin' }), added, url('/api/pantry'))
  assert.equal(added.statusCode, 200)
  assert.deepEqual([JSON.parse(added.body).item.id, JSON.parse(added.body).item.food], [cumin.id, 'ground cumin'])

  const batch = service.addItems({ items: [{ text: '1 garlic' }, { text: 'garlic salt' }] })
  assert.equal(batch.created, 1)
  assert.equal(batch.items[0].id, clove.id)

  // Different foods stay apart, whatever words they share.
  for (const name of ['garlic salt', 'garlic powder', 'bay leaf', 'ground beef']) {
    assert.equal(service.addItem({ food: name }).created, name !== 'garlic salt')
  }
  assert.deepEqual(service.listItems().map((item) => item.food).sort(),
    ['bay leaf', 'garlic clove', 'garlic powder', 'garlic salt', 'ground beef', 'ground cumin'])
}))

test('matchFoods finds an item under another name for the same thing', () => withPantry(({ service }) => {
  const clove = service.addItem({ food: 'garlic clove' }).item
  const turmeric = service.addItem({ food: 'turmeric', quantity: 400, unit: 'g' }).item
  const matched = service.matchFoods(['Garlic', 'ground turmeric', 'Garlic Salt', 'minced garlic'])
  assert.deepEqual(matched.map((entry) => [entry.food, entry.item?.id ?? null]),
    [['Garlic', clove.id], ['ground turmeric', turmeric.id], ['Garlic Salt', null], ['garlic', clove.id]])
}))

test('coverage answers every case', () => withPantry(({ service, ingredientService }) => {
  // What the list needs to know first; who covers it is checked below.
  const cover = (need) => {
    const { covered, remaining } = service.coverage(need)
    return { covered, remaining }
  }
  const id = (name) => ingredientService.findOrCreateFood(name).id
  service.addItem({ food: 'flour', quantity: 1, unit: 'kg' })
  service.addItem({ food: 'salt', quantity: 10, unit: 'g', staple: true })
  service.addItem({ food: 'oil' })
  service.addItem({ food: 'egg', quantity: 2 })
  service.addItem({ food: 'milk', quantity: 1, unit: 'cup' })

  // Nothing there: the whole need is left to buy.
  assert.deepEqual(cover({ foodId: id('butter'), quantity: 200, unit: 'g' }),
    { covered: 'none', remaining: { quantity: 200, unit: 'g' } })
  assert.deepEqual(cover({ foodId: id('butter') }), { covered: 'none', remaining: null })

  const full = { covered: 'full', remaining: null }
  // Staples and "have some" cover any amount.
  assert.deepEqual(cover({ foodId: id('salt'), quantity: 2, unit: 'kg' }), full)
  assert.deepEqual(cover({ foodId: id('oil'), quantity: 3, unit: 'cup' }), full)
  // A need without an amount is covered by any item.
  assert.deepEqual(cover({ foodId: id('flour') }), full)
  // Same dimension: compared converted.
  assert.deepEqual(cover({ foodId: id('flour'), quantity: 800, unit: 'g' }), full)
  assert.deepEqual(cover({ foodId: id('flour'), quantity: 1, unit: 'kg' }), full)
  assert.deepEqual(cover({ foodId: id('flour'), quantity: 1500, unit: 'g' }),
    { covered: 'partial', remaining: { quantity: 500, unit: 'g' } })
  assert.deepEqual(cover({ foodId: id('milk'), quantity: 2, unit: 'cup' }),
    { covered: 'partial', remaining: { quantity: 1, unit: 'cup' } })
  // Counts compare with counts.
  assert.deepEqual(cover({ foodId: id('egg'), quantity: 3 }),
    { covered: 'partial', remaining: { quantity: 1, unit: null } })
  assert.deepEqual(cover({ foodId: id('egg'), quantity: 2 }), full)
  // Different dimensions count as "have some".
  assert.deepEqual(cover({ foodId: id('flour'), quantity: 3, unit: 'cup' }), full)
  assert.deepEqual(cover({ foodId: id('egg'), quantity: 100, unit: 'g' }), full)
  assert.deepEqual(cover({ foodId: id('flour'), quantity: 1, unit: 'pinch' }), full)

  // The item that covers, whether it is a staple, and what a partial has.
  const flour = service.listItems().find((item) => item.food === 'flour')
  assert.deepEqual(service.coverage({ foodId: id('flour'), quantity: 1500, unit: 'g' }),
    { covered: 'partial', remaining: { quantity: 500, unit: 'g' }, itemId: flour.id, staple: false, have: { quantity: 1000, unit: 'g' } })
  assert.equal(service.coverage({ foodId: id('salt'), quantity: 2, unit: 'kg' }).staple, true)
  assert.deepEqual(service.coverage({ foodId: id('butter') }), { covered: 'none', remaining: null, itemId: null, staple: false, have: null })
}))

test('updates change quantity, unit, note and staple', () => withPantry(({ service }) => {
  const { item } = service.addItem({ text: '2 kg flour' })
  assert.equal(service.updateItem(item.id, { quantity: 3 }).quantity, 3)
  const grams = service.updateItem(item.id, { quantity: 750, unit: 'g' })
  assert.deepEqual([grams.quantity, grams.unit], [750, 'g'])
  const some = service.updateItem(item.id, { quantity: null })
  assert.deepEqual([some.quantity, some.unit], [null, null])
  const staple = service.updateItem(item.id, { staple: true, note: 'bread flour' })
  assert.equal(staple.staple, true)
  assert.equal(staple.note, 'bread flour')
  assert.equal(service.updateItem(item.id, { note: '' }).note, null)
  rejects(() => service.updateItem(item.id, { unit: 'kg' }), 'quantity')
  assert.throws(() => service.updateItem(9999, {}), (error) => error.statusCode === 404)
}))

test('validation names the field', () => withPantry(({ service, db, ingredientService }) => {
  rejects(() => service.addItem({ food: 'flour', quantity: 0 }), 'quantity')
  rejects(() => service.addItem({ food: 'flour', quantity: 100001 }), 'quantity')
  rejects(() => service.addItem({ food: 'flour', quantity: '2' }), 'quantity')
  rejects(() => service.addItem({ food: 'flour', quantity: 2, unit: 'cubit' }), 'unit')
  rejects(() => service.addItem({ food: 'flour', unit: 'kg' }), 'quantity')
  rejects(() => service.addItem({ food: 'flour', note: 'x'.repeat(301) }), 'note')
  rejects(() => service.addItem({ food: 'flour', staple: 'yes' }), 'staple')
  rejects(() => service.addItem({ food: '  ' }), 'food')
  rejects(() => service.addItem({ text: '' }), 'text')
  rejects(() => service.addItem({ text: '2 kg' }), 'text')
  rejects(() => service.addItem([]), 'object')
  assert.equal(service.listItems().length, 0)

  const insert = db.prepare('INSERT INTO pantry_items (food_id) VALUES (?)')
  db.exec('BEGIN')
  for (let i = 0; i < 2000; i++) insert.run(ingredientService.findOrCreateFood(`food ${i}`).id)
  db.exec('COMMIT')
  rejects(() => service.addItem({ food: 'one more' }), '2000')
}))

test('the list is sorted by category then food, and filters', () => withPantry(({ service }) => {
  for (const food of ['yogurt', 'apple', 'flour', 'banana', 'milk']) service.addItem({ food })
  service.addItem({ food: 'salt', staple: true })
  const list = service.listItems()
  const order = list.map((item) => item.food)
  const categories = list.map((item) => item.category)
  // Categories stay together and names are alphabetical within one.
  for (let i = 1; i < list.length; i++) {
    if (categories[i] === categories[i - 1]) assert.ok(order[i - 1].localeCompare(order[i]) < 0)
    else assert.ok(!categories.slice(0, i - 1).includes(categories[i]))
  }
  assert.deepEqual(service.listItems({ q: 'bananas' }).map((item) => item.food), ['banana'])
  assert.deepEqual(service.listItems({ staple: true }).map((item) => item.food), ['salt'])
  assert.equal(service.listItems({ staple: false }).length, 5)
}))

test('the routes list, add, update and delete', () => withPantry(async ({ routes }) => {
  const created = response()
  await routes.handle(request('POST', { text: '2 kg flour' }), created, url('/api/pantry'))
  assert.equal(created.statusCode, 201)
  const item = JSON.parse(created.body).item
  assert.deepEqual(Object.keys(item).sort(), ['category', 'food', 'foodId', 'id', 'note', 'quantity', 'staple', 'unit', 'updatedAt'])

  const added = response()
  await routes.handle(request('POST', { text: '500 g flour' }), added, url('/api/pantry'))
  assert.equal(added.statusCode, 200)
  assert.equal(JSON.parse(added.body).item.quantity, 2.5)

  const salt = response()
  await routes.handle(request('POST', { food: 'salt', staple: true }), salt, url('/api/pantry'))
  assert.equal(salt.statusCode, 201)

  const staples = response()
  await routes.handle(request('GET'), staples, url('/api/pantry?staple=true'))
  assert.deepEqual(JSON.parse(staples.body).items.map((entry) => entry.food), ['salt'])

  const search = response()
  await routes.handle(request('GET'), search, url('/api/pantry?q=flo'))
  assert.deepEqual(JSON.parse(search.body).items.map((entry) => entry.food), ['flour'])

  const patched = response()
  await routes.handle(request('PATCH', { quantity: null, unit: null }), patched, url(`/api/pantry/${item.id}`))
  assert.equal(JSON.parse(patched.body).item.quantity, null)

  const removed = response()
  await routes.handle(request('DELETE'), removed, url(`/api/pantry/${item.id}`))
  assert.equal(removed.statusCode, 204)

  await assert.rejects(routes.handle(request('DELETE'), response(), url(`/api/pantry/${item.id}`)),
    (error) => error.statusCode === 404)
  await assert.rejects(routes.handle(request('PATCH', { note: 5 }), response(), url('/api/pantry/1')),
    (error) => error.statusCode === 404)

  const wrong = response()
  await routes.handle(request('PUT'), wrong, url('/api/pantry'))
  assert.equal(wrong.statusCode, 405)
  assert.equal(await routes.handle(request('GET'), response(), url('/api/pantryx')), false)
}))

test('several items are removed at once and unknown ids are skipped', () => withPantry(({ service }) => {
  const ids = ['flour', 'rice', 'milk', 'salt'].map((food) => service.addItem({ food }).item.id)
  assert.deepEqual(service.removeItems({ ids: [ids[0], ids[1], ids[1], 9999] }), { removed: 2 })
  assert.deepEqual(service.listItems().map((item) => item.food).sort(), ['milk', 'salt'])
  for (const body of [{}, { ids: [] }, { ids: ['1'] }, { ids: [0] }, { ids: Array.from({ length: 501 }, (_, i) => i + 1) }, null]) {
    assert.throws(() => service.removeItems(body), (error) => error.statusCode === 400)
  }
  assert.equal(service.listItems().length, 2)
}))

test('clearing the pantry can keep the staples', () => withPantry(({ service }) => {
  service.addItem({ food: 'flour', quantity: 1, unit: 'kg' })
  service.addItem({ food: 'egg' })
  service.addItem({ food: 'salt', staple: true })
  assert.throws(() => service.clearItems({ keepStaples: 'yes' }), (error) => error.statusCode === 400)
  assert.deepEqual(service.clearItems({ keepStaples: true }), { removed: 2 })
  assert.deepEqual(service.listItems().map((item) => item.food), ['salt'])
  assert.deepEqual(service.clearItems({}), { removed: 1 })
  assert.equal(service.listItems().length, 0)
}))

test('the remove and clear routes', () => withPantry(async ({ service, routes }) => {
  const flour = service.addItem({ food: 'flour' }).item
  service.addItem({ food: 'salt', staple: true })
  const removed = response()
  await routes.handle(request('POST', { ids: [flour.id] }), removed, new URL('http://platai.test/api/pantry/remove'))
  assert.equal(removed.statusCode, 200)
  assert.deepEqual(JSON.parse(removed.body), { removed: 1 })
  const cleared = response()
  await routes.handle(request('POST'), cleared, new URL('http://platai.test/api/pantry/clear'))
  assert.deepEqual(JSON.parse(cleared.body), { removed: 1 })
  const wrong = response()
  await routes.handle(request('GET'), wrong, new URL('http://platai.test/api/pantry/clear'))
  assert.equal(wrong.statusCode, 405)
}))
