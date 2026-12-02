import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { createApp } from '../src/server/app.js'
import { loadConfig } from '../src/server/config/config.js'
import { openDatabase } from '../src/server/db/connection.js'
import { ingredientText, isoDuration } from '../src/server/recipes/export.js'

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16)])

async function withApp(run) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'platai-export-'))
  const log = console.log
  console.log = () => {}
  const db = openDatabase(path.join(directory, 'test.db'))
  console.log = log
  const server = createApp({ config: loadConfig({ PLATAI_DATA_DIR: directory }), db, clientDist: path.join(directory, 'missing') })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  const send = (method, pathname, body, type = 'application/json') => fetch(`${base}${pathname}`, {
    method,
    headers: body === undefined ? {} : { 'content-type': type },
    body: body === undefined ? undefined : type === 'application/json' ? JSON.stringify(body) : body
  })
  try {
    return await run({ base, send })
  } finally {
    await new Promise((resolve) => server.close(resolve))
    db.close()
    fs.rmSync(directory, { recursive: true, force: true })
  }
}

test('durations and ingredient text', () => {
  assert.equal(isoDuration(90), 'PT1H30M')
  assert.equal(isoDuration(45), 'PT45M')
  assert.equal(isoDuration(120), 'PT2H')
  assert.equal(isoDuration(0), 'PT0M')
  assert.equal(isoDuration(null), undefined)
  const line = (fields) => ({ group: null, quantity: null, quantityMax: null, unit: null, food: null, note: null, optional: false, original: null, ...fields })
  assert.equal(ingredientText(line({ quantity: 1.5, unit: 'cup', food: 'flour', note: 'sifted' })), '1 1/2 cups flour, sifted')
  assert.equal(ingredientText(line({ quantity: 2, quantityMax: 3, unit: 'clove', food: 'garlic' })), '2-3 cloves garlic')
  assert.equal(ingredientText(line({ quantity: 250, unit: 'g', food: 'butter', optional: true })), '250 g butter (optional)')
  assert.equal(ingredientText(line({ unit: 'to-taste', food: 'salt' })), 'salt to taste')
  assert.equal(ingredientText(line({ quantity: 2, food: 'egg' })), '2 eggs')
  assert.equal(ingredientText(line({ quantity: 3, food: 'tomato' })), '3 tomatoes')
  assert.equal(ingredientText(line({ quantity: 1, food: 'lemon' })), '1 lemon')
  assert.equal(ingredientText(line({ quantity: 200, unit: 'g', food: 'cherry' })), '200 g cherry')
  assert.equal(ingredientText(line({ note: 'Anything you like' })), 'Anything you like')
  assert.equal(ingredientText(line({ original: 'mystery' })), 'mystery')
})

test('one recipe exports as schema.org with Platai fields', () => withApp(async ({ base, send }) => {
  await send('POST', '/api/recipes', {
    name: 'Soup',
    description: 'Warm.',
    servings: 4,
    yieldText: '2 litres',
    prepMinutes: 15,
    cookMinutes: 75,
    category: 'soup',
    cuisine: 'French',
    tags: ['winter', 'easy'],
    rating: 4,
    favourite: true,
    notes: 'Use the big pot.',
    sourceUrl: 'https://example.com/soup',
    sourceName: 'Example',
    ingredients: ['4 onions, sliced', 'For serving:', '4 slices bread'],
    steps: ['Slice.', { group: 'Finish', text: 'Toast the bread.' }, { group: 'Finish', text: 'Serve.' }]
  })
  await send('POST', '/api/recipes/soup/image', PNG, 'image/png')

  const json = await (await send('GET', '/api/recipes/soup/export')).json()
  assert.equal(json['@context'], 'https://schema.org')
  assert.equal(json['@type'], 'Recipe')
  assert.equal(json.name, 'Soup')
  assert.equal(json.description, 'Warm.')
  assert.equal(json.url, 'https://example.com/soup')
  assert.ok(json.image.startsWith(`${base}/media/recipes/`))
  assert.deepEqual(json.recipeYield, ['4', '2 litres'])
  assert.equal(json.prepTime, 'PT15M')
  assert.equal(json.cookTime, 'PT1H15M')
  assert.equal(json.totalTime, 'PT1H30M')
  assert.equal(json.recipeCategory, 'soup')
  assert.equal(json.recipeCuisine, 'French')
  assert.equal(json.keywords, 'easy, winter')
  assert.deepEqual(json.recipeIngredient, ['4 onions, sliced', '4 slices bread'])
  assert.deepEqual(json.recipeInstructions, [
    { '@type': 'HowToStep', text: 'Slice.' },
    { '@type': 'HowToSection', name: 'Finish', itemListElement: [{ '@type': 'HowToStep', text: 'Toast the bread.' }, { '@type': 'HowToStep', text: 'Serve.' }] }
  ])
  assert.equal(json.platai.version, 1)
  assert.equal(json.platai.rating, 4)
  assert.equal(json.platai.favourite, true)
  assert.deepEqual(json.platai.tags, ['easy', 'winter'])
  assert.deepEqual(json.platai.ingredients[1], {
    group: 'For serving', quantity: 4, quantityMax: null, unit: 'slice', food: 'bread', note: null, optional: false, original: '4 slices bread'
  })
  assert.equal('notes' in json.platai, false)

  const withNotes = await (await send('GET', '/api/recipes/soup/export?notes=1')).json()
  assert.equal(withNotes.platai.notes, 'Use the big pot.')
  assert.equal((await send('GET', '/api/recipes/missing/export')).status, 404)
  assert.equal((await send('POST', '/api/recipes/soup/export', {})).status, 405)
}))

test('the library export is a download of non-archived recipes, or all of them', () => withApp(async ({ send }) => {
  for (const name of ['Bread', 'Apple Pie', 'Old Stew']) await send('POST', '/api/recipes', { name })
  await send('PATCH', '/api/recipes/old-stew', { archived: true })

  const response = await send('GET', '/api/recipes/export')
  assert.equal(response.status, 200)
  assert.match(response.headers.get('content-disposition'), /^attachment; filename="platai-recipes-\d{4}-\d{2}-\d{2}\.json"$/)
  const list = await response.json()
  assert.deepEqual(list.map((recipe) => recipe.name), ['Apple Pie', 'Bread'])

  const all = await (await send('GET', '/api/recipes/export?archived=1')).json()
  assert.deepEqual(all.map((recipe) => recipe.name), ['Apple Pie', 'Bread', 'Old Stew'])
}))
