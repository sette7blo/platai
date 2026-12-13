import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'

import { openDatabase } from '../src/server/db/connection.js'
import { foodCoreName, foodMatchKey, guessCategory, noteAlternatives, normalizeFoodName, pluralFoodName } from '../src/server/ingredients/food-names.js'
import { createIngredientService } from '../src/server/ingredients/service.js'
import { createIngredientRoutes } from '../src/server/ingredients/routes.js'

async function withFoods(run) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'platai-foods-'))
  const db = openDatabase(path.join(directory, 'test.db'))
  try {
    const service = createIngredientService(db)
    return await run({ db, service, routes: createIngredientRoutes(service) })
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

const url = (pathname) => new URL(`http://platai.test${pathname}`)

function rejectsWith(fn, status, pattern) {
  assert.throws(fn, (error) => {
    assert.equal(error.statusCode, status)
    if (pattern) assert.match(error.message, pattern)
    return true
  })
}

test('food names are trimmed, collapsed and folded to singular', () => {
  const cases = {
    '  red   onions ': 'red onion',
    onions: 'onion',
    tomatoes: 'tomato',
    potatoes: 'potato',
    peaches: 'peach',
    radishes: 'radish',
    berries: 'berry',
    'bay leaves': 'bay leaf',
    cookies: 'cookie',
    eggs: 'egg',
    cheeses: 'cheese',
    'Cherry Tomatoes': 'Cherry Tomato',
    asparagus: 'asparagus',
    hummus: 'hummus',
    couscous: 'couscous',
    molasses: 'molasses',
    'rolled oats': 'rolled oats',
    'collard greens': 'collard greens',
    'sea bass': 'sea bass',
    flour: 'flour',
    gas: 'gas',
    '': ''
  }
  for (const [input, expected] of Object.entries(cases)) assert.equal(normalizeFoodName(input), expected, input)
})

test('food names pluralize for display', () => {
  const cases = {
    onion: 'onions', 'red onion': 'red onions', tomato: 'tomatoes', berry: 'berries', peach: 'peaches',
    'bay leaf': 'bay leaves', egg: 'eggs', hummus: 'hummus', 'rolled oats': 'rolled oats', 'Cherry Tomato': 'Cherry Tomatoes',
    day: 'days', 'mixed nuts': 'mixed nuts', 'pak choi (baby)': 'pak choi (baby)'
  }
  for (const [input, expected] of Object.entries(cases)) assert.equal(pluralFoodName(input), expected, input)
})

test('a shopping category is guessed from keywords, with the last noun winning', () => {
  const cases = {
    milk: 'dairy', 'whole milk': 'dairy', 'chicken thighs': 'meat', 'chicken stock': 'pantry',
    'red onions': 'produce', 'peanut butter': 'pantry', butter: 'dairy', 'black pepper': 'spices',
    'red bell pepper': 'produce', 'frozen peas': 'frozen', 'sourdough bread': 'bakery',
    'olive oil': 'pantry', 'ground cumin': 'spices', 'white wine': 'drinks', 'aluminium foil': 'household',
    'dragon fruit': 'other', eggs: 'dairy'
  }
  for (const [name, category] of Object.entries(cases)) assert.equal(guessCategory(name), category, name)
})

test('preparation and size words are not part of the food', () => {
  assert.equal(foodCoreName('minced garlic'), 'garlic')
  assert.equal(foodCoreName('Large Eggs'), 'Egg')
  assert.equal(foodCoreName('boneless skinless chicken breasts'), 'chicken breast')
  assert.equal(foodCoreName('finely chopped fresh parsley'), 'parsley')
  // Words that make a different product stay.
  assert.equal(foodCoreName('ground beef'), 'ground beef')
  assert.equal(foodCoreName('frozen cauliflower rice'), 'frozen cauliflower rice')
  assert.equal(foodCoreName('unsalted butter'), 'unsalted butter')
  assert.equal(foodCoreName('dried oregano'), 'dried oregano')
  // Only leading words, and never the whole name.
  assert.equal(foodCoreName('garlic, minced'), 'garlic, minced')
  assert.equal(foodCoreName('large'), 'large')
})

test('linking a food drops preparation words, renaming does not', () => withFoods(({ service }) => {
  const garlic = service.findOrCreateFood('garlic')
  assert.equal(service.findOrCreateFood('minced garlic').id, garlic.id)
  assert.equal(service.findOrCreateFood('3 Freshly Minced Garlic'.slice(2)).id, garlic.id)
  const renamed = service.updateFood(garlic.id, { name: 'roasted garlic' })
  assert.equal(renamed.name, 'roasted garlic')
}))

test('findOrCreateFood is idempotent across spellings', () => withFoods(({ db, service }) => {
  const first = service.findOrCreateFood('Red Onions')
  assert.equal(first.name, 'Red Onion')
  assert.equal(first.category, 'produce')
  for (const spelling of ['red onion', ' RED  ONIONS ', 'Red Onion']) {
    assert.equal(service.findOrCreateFood(spelling).id, first.id, spelling)
  }
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM foods').get().n, 1)
  assert.notEqual(service.findOrCreateFood('onion').id, first.id)
  assert.deepEqual(service.getFood(first.id), first)
  assert.equal(service.getFood(999), null)
  rejectsWith(() => service.findOrCreateFood('   '), 400, /name/)
  rejectsWith(() => service.findOrCreateFood(null), 400, /name/)
  rejectsWith(() => service.findOrCreateFood('x'.repeat(101)), 400, /name/)
}))

test('foods are listed by name with search and category filters', () => withFoods(({ service }) => {
  for (const name of ['milk', 'butter', 'chicken thighs', 'peanut butter', '50%_mix']) service.findOrCreateFood(name)
  assert.deepEqual(service.listFoods().map((food) => food.name), ['50%_mix', 'butter', 'chicken thigh', 'milk', 'peanut butter'])
  assert.deepEqual(service.listFoods({ q: 'BUTTER' }).map((food) => food.name), ['butter', 'peanut butter'])
  assert.deepEqual(service.listFoods({ category: 'dairy' }).map((food) => food.name), ['butter', 'milk'])
  assert.deepEqual(service.listFoods({ q: 'butter', category: 'pantry' }).map((food) => food.name), ['peanut butter'])
  assert.deepEqual(service.listFoods({ q: '%' }).map((food) => food.name), ['50%_mix'])
  assert.deepEqual(service.listFoods({ q: '_' }).map((food) => food.name), ['50%_mix'])
  rejectsWith(() => service.listFoods({ category: 'snacks' }), 400, /category/)
}))

test('foods can be renamed and recategorized, but not onto another name', () => withFoods(({ service }) => {
  const scallion = service.findOrCreateFood('scallions')
  const greenOnion = service.findOrCreateFood('green onion')
  const renamed = service.updateFood(scallion.id, { name: 'Spring Onions' })
  assert.equal(renamed.name, 'Spring Onion')
  assert.equal(renamed.category, 'produce')
  assert.equal(service.updateFood(scallion.id, { category: 'other' }).name, 'Spring Onion')
  assert.equal(service.updateFood(scallion.id, { name: 'spring onion' }).name, 'spring onion')

  rejectsWith(() => service.updateFood(scallion.id, { name: 'GREEN ONIONS' }), 409, /green onion/)
  rejectsWith(() => service.updateFood(scallion.id, { category: 'snacks' }), 400, /category/)
  rejectsWith(() => service.updateFood(scallion.id, { name: '' }), 400, /name/)
  rejectsWith(() => service.updateFood(999, { name: 'x' }), 404)
  assert.equal(service.getFood(greenOnion.id).name, 'green onion')
  assert.equal(service.getFood(scallion.id).category, 'other')
}))

test('the food routes list and update foods', () => withFoods(async ({ service, routes }) => {
  const milk = service.findOrCreateFood('milk')
  service.findOrCreateFood('flour')

  const list = response()
  await routes.handle(request('GET'), list, url('/api/foods?q=mil'))
  assert.deepEqual(JSON.parse(list.body).foods.map((food) => food.name), ['milk'])

  const byCategory = response()
  await routes.handle(request('GET'), byCategory, url('/api/foods?category=pantry'))
  assert.deepEqual(JSON.parse(byCategory.body).foods.map((food) => food.name), ['flour'])

  const patch = response()
  await routes.handle(request('PATCH', { name: 'oat milk', category: 'drinks', ignored: true }), patch, url(`/api/foods/${milk.id}`))
  assert.equal(patch.statusCode, 200)
  assert.deepEqual(
    [JSON.parse(patch.body).food.name, JSON.parse(patch.body).food.category],
    ['oat milk', 'drinks']
  )

  await assert.rejects(
    routes.handle(request('PATCH', { name: 'flour' }), response(), url(`/api/foods/${milk.id}`)),
    (error) => error.statusCode === 409
  )
  const wrongMethod = response()
  await routes.handle(request('DELETE'), wrongMethod, url(`/api/foods/${milk.id}`))
  assert.equal(wrongMethod.statusCode, 405)
  assert.equal(await routes.handle(request('GET'), response(), url('/api/foods/abc')), false)
}))

test('the match key joins names of one food and keeps other products apart', () => {
  assert.equal(foodMatchKey('Garlic Cloves'), 'garlic')
  assert.equal(foodMatchKey('minced garlic'), 'garlic')
  assert.equal(foodMatchKey('celery stalks'), 'celery')
  assert.equal(foodMatchKey('ground turmeric'), 'turmeric')
  assert.equal(foodMatchKey('ground black pepper'), 'black pepper')
  assert.equal(foodMatchKey('Passata'), 'passata')
  for (const name of ['ground beef', 'ground ginger', 'ground coriander', 'bay leaf', 'clove']) {
    assert.equal(foodMatchKey(name), name)
  }
})

test('a note offers alternatives only after "or"', () => {
  assert.deepEqual(noteAlternatives('1 can, or passata'), ['passata'])
  assert.deepEqual(noteAlternatives('or olive oil or butter'), ['olive oil', 'butter'])
  assert.deepEqual(noteAlternatives('or coconut milk, or half and half*'), ['coconut milk', 'half and half'])
  assert.deepEqual(noteAlternatives('or breadcrumbs of your choice'), ['breadcrumbs'])
  assert.deepEqual(noteAlternatives('1 red or orange, chopped'), [])
  assert.deepEqual(noteAlternatives(null), [])
})
