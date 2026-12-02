import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { openDatabase } from '../src/server/db/connection.js'
import { createIngredientService } from '../src/server/ingredients/service.js'
import { createRecipeService } from '../src/server/recipes/service.js'

async function withLibrary(run) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'platai-search-'))
  const db = openDatabase(path.join(directory, 'test.db'))
  try {
    const service = createRecipeService(db, { ingredientService: createIngredientService(db) })
    const add = (recipe, createdAt) => {
      const created = service.createRecipe(recipe)
      if (createdAt) db.prepare('UPDATE recipes SET created_at = ? WHERE slug = ?').run(createdAt, created.slug)
      return created
    }
    add({ name: 'Banana Bread', category: 'baking', tags: ['sweet'], prepMinutes: 15, cookMinutes: 60, ingredients: ['3 ripe bananas', '250 g flour'] }, '2026-01-01 10:00:00')
    add({ name: 'Onion Soup', category: 'soup', cuisine: 'French', tags: ['winter'], totalMinutes: 50, favourite: true, ingredients: ['4 onions', '1 l beef stock'] }, '2026-02-01 10:00:00')
    add({ name: 'Greek Salad', category: 'salad', cuisine: 'Greek', tags: ['quick', 'summer'], prepMinutes: 10, ingredients: ['1 red onion', '200 g feta'] }, '2026-03-01 10:00:00')
    add({ name: 'apple crumble', category: 'dessert', tags: ['sweet'], ingredients: ['4 apples'] }, '2026-04-01 10:00:00')
    const old = add({ name: 'Old Stew', category: 'main', tags: ['winter'], ingredients: ['1 onion'] }, '2026-05-01 10:00:00')
    service.updateRecipe(old.slug, { archived: true })
    return await run({ service })
  } finally {
    db.close()
    fs.rmSync(directory, { recursive: true, force: true })
  }
}

const names = (result) => result.recipes.map((recipe) => recipe.name)

test('the list returns summaries sorted by name, without archived recipes', () => withLibrary(({ service }) => {
  const result = service.listRecipes()
  assert.deepEqual(names(result), ['apple crumble', 'Banana Bread', 'Greek Salad', 'Onion Soup'])
  assert.equal(result.total, 4)
  const bread = result.recipes[1]
  assert.equal(bread.ingredients, undefined)
  assert.equal(bread.steps, undefined)
  assert.deepEqual(bread.tags, ['sweet'])
  assert.equal(bread.totalMinutes, 75)
}))

test('q searches name, tags, cuisine and ingredient foods', () => withLibrary(({ service }) => {
  assert.deepEqual(names(service.listRecipes({ q: 'bread' })), ['Banana Bread'])
  assert.deepEqual(names(service.listRecipes({ q: 'SUMMER' })), ['Greek Salad'])
  assert.deepEqual(names(service.listRecipes({ q: 'french' })), ['Onion Soup'])
  assert.deepEqual(names(service.listRecipes({ q: 'feta' })), ['Greek Salad'])
  assert.deepEqual(names(service.listRecipes({ q: 'onions' })), ['Greek Salad', 'Onion Soup'])
  assert.deepEqual(names(service.listRecipes({ q: 'onion', archived: '1' })), ['Old Stew'])
  assert.deepEqual(names(service.listRecipes({ q: '%' })), [])
  assert.deepEqual(names(service.listRecipes({ q: 'nothing like this' })), [])
}))

test('filters: category, tag, favourite, maxMinutes, archived', () => withLibrary(({ service }) => {
  assert.deepEqual(names(service.listRecipes({ category: 'soup' })), ['Onion Soup'])
  assert.deepEqual(names(service.listRecipes({ tag: 'Sweet' })), ['apple crumble', 'Banana Bread'])
  assert.deepEqual(names(service.listRecipes({ favourite: '1' })), ['Onion Soup'])
  assert.deepEqual(names(service.listRecipes({ favourite: 'true' })), ['Onion Soup'])
  assert.deepEqual(names(service.listRecipes({ maxMinutes: '20' })), ['Greek Salad'])
  assert.deepEqual(names(service.listRecipes({ maxMinutes: '60' })), ['Greek Salad', 'Onion Soup'])
  assert.deepEqual(names(service.listRecipes({ archived: '1' })), ['Old Stew'])
  assert.deepEqual(names(service.listRecipes({ tag: 'winter', category: 'soup', favourite: '1' })), ['Onion Soup'])
}))

test('sort, limit and offset', () => withLibrary(({ service }) => {
  assert.deepEqual(names(service.listRecipes({ sort: 'newest' })), ['apple crumble', 'Greek Salad', 'Onion Soup', 'Banana Bread'])
  const page = service.listRecipes({ sort: 'newest', limit: '2', offset: '1' })
  assert.deepEqual(names(page), ['Greek Salad', 'Onion Soup'])
  assert.equal(page.total, 4)
  assert.deepEqual(names(service.listRecipes({ offset: '10' })), [])
}))

test('invalid list parameters are 400 with the parameter named', () => withLibrary(({ service }) => {
  const cases = [
    [{ sort: 'rating' }, 'sort'], [{ category: 'lunch' }, 'category'], [{ limit: '0' }, 'limit'],
    [{ limit: '201' }, 'limit'], [{ offset: '-1' }, 'offset'], [{ maxMinutes: 'abc' }, 'maxMinutes']
  ]
  for (const [query, field] of cases) {
    assert.throws(() => service.listRecipes(query), (error) => error.statusCode === 400 && error.message.includes(field), field)
  }
}))
