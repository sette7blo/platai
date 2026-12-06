import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'

import { openDatabase } from '../src/server/db/connection.js'
import { createIngredientService } from '../src/server/ingredients/service.js'
import { createRecipeService } from '../src/server/recipes/service.js'
import { createRecipeRoutes } from '../src/server/recipes/routes.js'
import { slugify } from '../src/server/recipes/slug.js'

async function withRecipes(run) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'platai-recipes-'))
  const db = openDatabase(path.join(directory, 'test.db'))
  try {
    const ingredientService = createIngredientService(db)
    const service = createRecipeService(db, { ingredientService, dataDir: directory })
    return await run({ db, service, ingredientService, routes: createRecipeRoutes(service) })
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

function rejects400(fn, field) {
  assert.throws(fn, (error) => {
    assert.equal(error.statusCode, 400)
    assert.match(error.message, new RegExp(field))
    return true
  }, field)
}

test('a recipe created from text lines parses ingredients and links foods', () => withRecipes(({ service, ingredientService }) => {
  const recipe = service.createRecipe({
    name: '  Tomato Soup ',
    servings: 2,
    prepMinutes: 10,
    cookMinutes: 25,
    ingredients: ['2 tbsp olive oil', '1 onion, diced', 'For the topping:', '2 tbsp cream (optional)', '   '],
    steps: ['Soften the onion.', { group: 'Finish', text: 'Blend.' }, '  '],
    tags: ['Vegetarian', 'quick', 'vegetarian'],
    category: 'soup',
    sourceUrl: 'https://example.com/soup',
    unknown: 'ignored'
  })
  assert.equal(recipe.slug, 'tomato-soup')
  assert.equal(recipe.name, 'Tomato Soup')
  assert.equal(recipe.totalMinutes, 35)
  assert.deepEqual(recipe.tags, ['quick', 'vegetarian'])
  assert.deepEqual(recipe.steps, [{ group: null, text: 'Soften the onion.' }, { group: 'Finish', text: 'Blend.' }])
  assert.deepEqual(recipe.ingredients.map((line) => [line.group, line.quantity, line.unit, line.food, line.note, line.optional]), [
    [null, 2, 'tbsp', 'olive oil', null, false],
    [null, 1, null, 'onion', 'diced', false],
    ['For the topping', 2, 'tbsp', 'cream', null, true]
  ])
  assert.equal(recipe.ingredients[1].original, '1 onion, diced')
  assert.equal(recipe.ingredients[1].foodId, ingredientService.findOrCreateFood('onions').id)
  assert.equal(recipe.favourite, false)
  assert.equal(recipe.archived, false)
  assert.ok(recipe.createdAt)
  assert.deepEqual(service.getRecipe('tomato-soup'), recipe)
}))

test('food names show as the recipe wrote them, and counted lines follow their count', () => withRecipes(({ service, ingredientService }) => {
  const recipe = service.createRecipe({
    name: 'Cabbage Soup',
    servings: 4,
    ingredients: ['1 tsp red pepper flakes', '2 tsp Coconut Aminos', '3 cups green cabbage', '2 onions', 'fresh herbs']
  })
  assert.deepEqual(recipe.ingredients.map((line) => [line.food, line.foodPlural]), [
    ['red pepper flakes', 'red pepper flakes'],
    ['Coconut Aminos', 'Coconut Aminos'],
    ['green cabbage', 'green cabbages'],
    ['onion', 'onions'],
    ['fresh herbs', 'fresh herbs']
  ])
  assert.equal(recipe.ingredients[0].foodId, ingredientService.findOrCreateFood('red pepper flake').id)

  // The editor sends the names back as shown; saving keeps them.
  const saved = service.updateRecipe('cabbage-soup', { ingredients: recipe.ingredients })
  assert.deepEqual(saved.ingredients.map((line) => line.food), ['red pepper flakes', 'Coconut Aminos', 'green cabbage', 'onion', 'fresh herbs'])

  // A renamed catalog food shows its new name in place of the old text.
  ingredientService.updateFood(recipe.ingredients[0].foodId, { name: 'chili flake' })
  assert.equal(service.getRecipe('cabbage-soup').ingredients[0].food, 'chili flake')
}))

test('preparation words link to the plain food and still show as written', () => withRecipes(({ service, ingredientService }) => {
  const recipe = service.createRecipe({
    name: 'Omelette',
    servings: 2,
    ingredients: ['3 cloves minced garlic', '2 large eggs', '1 cup finely chopped fresh parsley']
  })
  assert.deepEqual(recipe.ingredients.map((line) => [line.food, line.foodPlural]), [
    ['minced garlic', 'minced garlics'],
    ['large egg', 'large eggs'],
    ['finely chopped fresh parsley', 'finely chopped fresh parsleys']
  ])
  assert.deepEqual(recipe.ingredients.map((line) => ingredientService.getFood(line.foodId).name), ['garlic', 'egg', 'parsley'])
}))

test('a recipe accepts structured ingredient lines', () => withRecipes(({ service, ingredientService }) => {
  const flour = ingredientService.findOrCreateFood('flour')
  const recipe = service.createRecipe({
    name: 'Bread',
    ingredients: [
      { quantity: 500, unit: 'grams', foodId: flour.id, original: '500 g flour' },
      { group: 'Dough', quantity: 1, quantityMax: 2, unit: 'Teaspoons', food: 'Salt', note: 'fine' },
      { food: null, note: 'Anything else you like' },
      { quantity: 1, unit: 'splash', food: 'milk' }
    ]
  })
  assert.deepEqual(recipe.ingredients.map((line) => [line.group, line.quantity, line.quantityMax, line.unit, line.food, line.note]), [
    [null, 500, null, 'g', 'flour', null],
    ['Dough', 1, 2, 'tsp', 'Salt', 'fine'],
    [null, null, null, null, null, 'Anything else you like'],
    [null, 1, null, 'splash', 'milk', null]
  ])
  assert.equal(recipe.ingredients[0].foodId, flour.id)
  assert.equal(recipe.servings, 4)
  assert.equal(recipe.totalMinutes, null)
  rejects400(() => service.createRecipe({ name: 'X', ingredients: [{ foodId: 999 }] }), 'foodId')
}))

test('slugs are unique, avoid reserved paths and never change on rename', () => withRecipes(({ service }) => {
  assert.equal(slugify('Crème Brûlée & Friends!'), 'creme-brulee-and-friends')
  assert.equal(slugify('***'), 'recipe')
  assert.equal(service.createRecipe({ name: 'Pancakes' }).slug, 'pancakes')
  assert.equal(service.createRecipe({ name: 'pancakes' }).slug, 'pancakes-2')
  assert.equal(service.createRecipe({ name: 'PANCAKES!' }).slug, 'pancakes-3')
  assert.equal(service.createRecipe({ name: 'Export' }).slug, 'export-2')
  assert.equal(service.createRecipe({ name: 'New' }).slug, 'new-2')
  assert.equal(service.createRecipe({ name: 'Add' }).slug, 'add-2')
  const renamed = service.updateRecipe('pancakes', { name: 'Waffles' })
  assert.equal(renamed.slug, 'pancakes')
  assert.equal(renamed.name, 'Waffles')
}))

test('an update is partial, and replaces lists whole', () => withRecipes(({ service }) => {
  service.createRecipe({
    name: 'Salad', description: 'Green', ingredients: ['1 lettuce', '1 cucumber'], steps: ['Toss.'], tags: ['fresh'], rating: 4
  })
  let recipe = service.updateRecipe('salad', { favourite: true, description: null })
  assert.equal(recipe.favourite, true)
  assert.equal(recipe.description, null)
  assert.equal(recipe.ingredients.length, 2)
  assert.deepEqual(recipe.tags, ['fresh'])
  assert.equal(recipe.rating, 4)

  recipe = service.updateRecipe('salad', { ingredients: ['2 tomatoes'], steps: [], tags: ['summer', 'raw'] })
  assert.deepEqual(recipe.ingredients.map((line) => line.food), ['tomato'])
  assert.deepEqual(recipe.ingredients.map((line) => line.foodPlural), ['tomatoes'])
  assert.deepEqual(recipe.steps, [])
  assert.deepEqual(recipe.tags, ['raw', 'summer'])
  assert.equal(recipe.description, null)
}))

test('a failed update changes nothing', () => withRecipes(({ service }) => {
  service.createRecipe({ name: 'Stew', ingredients: ['1 kg beef'], tags: ['winter'] })
  rejects400(() => service.updateRecipe('stew', { ingredients: ['1 potato'], tags: ['x'.repeat(31)] }), 'tags')
  const recipe = service.getRecipe('stew')
  assert.deepEqual(recipe.ingredients.map((line) => line.food), ['beef'])
  assert.deepEqual(recipe.tags, ['winter'])
}))

test('archive, unarchive and delete', () => withRecipes(({ db, service }) => {
  service.createRecipe({ name: 'Old Favourite', ingredients: ['1 egg'], tags: ['x'] })
  const archived = service.updateRecipe('old-favourite', { archived: true })
  assert.equal(archived.archived, true)
  assert.ok(archived.archivedAt)
  assert.equal(service.updateRecipe('old-favourite', { archived: true }).archivedAt, archived.archivedAt)
  assert.equal(service.updateRecipe('old-favourite', { archived: false }).archived, false)

  service.deleteRecipe('old-favourite')
  assert.throws(() => service.getRecipe('old-favourite'), (error) => error.statusCode === 404)
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM recipe_ingredients').get().n, 0)
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM recipe_tags').get().n, 0)
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM foods').get().n, 1)
  assert.throws(() => service.deleteRecipe('old-favourite'), (error) => error.statusCode === 404)
  assert.throws(() => service.updateRecipe('missing', { name: 'x' }), (error) => error.statusCode === 404)
}))

test('every field is validated with the field named', () => withRecipes(({ service }) => {
  const cases = [
    [{}, 'name'],
    [{ name: '  ' }, 'name'],
    [{ name: 'x'.repeat(201) }, 'name'],
    [{ name: 'X', description: 'x'.repeat(2001) }, 'description'],
    [{ name: 'X', servings: 0 }, 'servings'],
    [{ name: 'X', servings: '4' }, 'servings'],
    [{ name: 'X', prepMinutes: 1.5 }, 'prepMinutes'],
    [{ name: 'X', cookMinutes: -1 }, 'cookMinutes'],
    [{ name: 'X', totalMinutes: 'soon' }, 'totalMinutes'],
    [{ name: 'X', category: 'lunch' }, 'category'],
    [{ name: 'X', cuisine: 'x'.repeat(61) }, 'cuisine'],
    [{ name: 'X', sourceUrl: 'javascript:alert(1)' }, 'sourceUrl'],
    [{ name: 'X', sourceUrl: 'not a url' }, 'sourceUrl'],
    [{ name: 'X', notes: 'x'.repeat(5001) }, 'notes'],
    [{ name: 'X', favourite: 'yes' }, 'favourite'],
    [{ name: 'X', rating: 6 }, 'rating'],
    [{ name: 'X', rating: 0 }, 'rating'],
    [{ name: 'X', archived: 1 }, 'archived'],
    [{ name: 'X', ingredients: 'flour' }, 'ingredients'],
    [{ name: 'X', ingredients: Array(101).fill('1 egg') }, 'ingredients'],
    [{ name: 'X', ingredients: ['x'.repeat(301)] }, 'ingredients'],
    [{ name: 'X', ingredients: [42] }, 'ingredients'],
    [{ name: 'X', ingredients: [{ quantity: -1, food: 'egg' }] }, 'quantity'],
    [{ name: 'X', ingredients: [{ quantity: 2, quantityMax: 1, food: 'egg' }] }, 'quantityMax'],
    [{ name: 'X', ingredients: [{ food: 'x'.repeat(101) }] }, 'food'],
    [{ name: 'X', steps: 'Mix.' }, 'steps'],
    [{ name: 'X', steps: Array(61).fill('Mix.') }, 'steps'],
    [{ name: 'X', steps: ['x'.repeat(2001)] }, 'steps'],
    [{ name: 'X', tags: Array.from({ length: 21 }, (_, i) => `t${i}`) }, 'tags'],
    [{ name: 'X', tags: ['x'.repeat(31)] }, 'tags'],
    [{ name: 'X', tags: [1] }, 'tags']
  ]
  for (const [input, field] of cases) rejects400(() => service.createRecipe(input), field)
  rejects400(() => service.createRecipe([]), 'object')
  assert.equal(service.listRecipes().total, 0)

  const limits = service.createRecipe({
    name: 'x'.repeat(200),
    ingredients: Array(100).fill('1 egg'),
    steps: Array(60).fill('x'.repeat(2000)),
    tags: Array.from({ length: 20 }, (_, i) => `t${i}`.padEnd(30, 'x'))
  })
  assert.equal(limits.ingredients.length, 100)
  assert.equal(limits.slug.length <= 80, true)
}))

test('the recipe routes create, read, update and delete', () => withRecipes(async ({ routes }) => {
  const created = response()
  await routes.handle(request('POST', { name: 'Pesto', ingredients: ['1 bunch basil'] }), created, url('/api/recipes'))
  assert.equal(created.statusCode, 201)
  assert.equal(JSON.parse(created.body).recipe.slug, 'pesto')

  const read = response()
  await routes.handle(request('GET'), read, url('/api/recipes/pesto'))
  assert.equal(JSON.parse(read.body).recipe.ingredients[0].unit, 'bunch')

  const patched = response()
  await routes.handle(request('PATCH', { rating: 5 }), patched, url('/api/recipes/pesto'))
  assert.equal(JSON.parse(patched.body).recipe.rating, 5)

  const list = response()
  await routes.handle(request('GET'), list, url('/api/recipes?q=basil'))
  assert.equal(JSON.parse(list.body).total, 1)
  assert.equal(JSON.parse(list.body).recipes[0].ingredients, undefined)

  const deleted = response()
  await routes.handle(request('DELETE'), deleted, url('/api/recipes/pesto'))
  assert.equal(deleted.statusCode, 204)
  await assert.rejects(routes.handle(request('GET'), response(), url('/api/recipes/pesto')), (error) => error.statusCode === 404)

  const wrong = response()
  await routes.handle(request('PUT'), wrong, url('/api/recipes'))
  assert.equal(wrong.statusCode, 405)
  assert.equal(await routes.handle(request('GET'), response(), url('/api/recipes/Bad_Slug')), false)
}))

test('a new recipe can take a picture Platai stored, such as an import\'s', () => withRecipes(async ({ service, routes }) => {
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16)])
  const image = service.storeImageFile(png)
  const created = response()
  await routes.handle(request('POST', { name: 'Toast', image }), created, url('/api/recipes'))
  assert.equal(created.statusCode, 201)
  assert.equal(JSON.parse(created.body).recipe.image, image)
  for (const bad of ['/media/recipes/nothere-0123456789abcdef.jpg', 'https://example.com/a.jpg', 5]) {
    await assert.rejects(routes.handle(request('POST', { name: 'Jam', image: bad }), response(), url('/api/recipes')), (error) => error.statusCode === 400)
  }
}))
