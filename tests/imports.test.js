import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'

import { openDatabase } from '../src/server/db/connection.js'
import { createIngredientService } from '../src/server/ingredients/service.js'
import { createRecipeService } from '../src/server/recipes/service.js'
import { createImportService } from '../src/server/imports/service.js'
import { createImportRoutes } from '../src/server/imports/routes.js'
import { httpError } from '../src/server/shared/http.js'

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16)])
const page = (name) => fs.readFileSync(new URL(`./fixtures/pages/${name}`, import.meta.url))

// Stands in for the network: page URLs map to fixtures, image URLs to bytes.
function fakeFetch(sites) {
  const calls = []
  async function fetch(url, options) {
    calls.push({ url, options })
    const site = sites[url]
    if (!site) throw httpError('The site could not be reached', 502)
    if (site instanceof Error) throw site
    return { url: site.finalUrl ?? url, contentType: site.type ?? 'text/html', charset: 'utf-8', body: site.body }
  }
  fetch.calls = calls
  return fetch
}

async function withImports(sites, run) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'platai-imports-'))
  const db = openDatabase(path.join(directory, 'test.db'))
  try {
    const recipeService = createRecipeService(db, { ingredientService: createIngredientService(db), dataDir: directory })
    const fetch = fakeFetch(sites)
    const service = createImportService({ recipeService, fetch })
    return await run({ db, service, recipeService, fetch, routes: createImportRoutes(service), directory })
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
  return { statusCode: 200, body: '', writeHead(status) { this.statusCode = status }, end(body = '') { this.body = body } }
}

const url = (pathname) => new URL(`http://platai.test${pathname}`)

test('a URL import reads the JSON-LD and downloads the image into a draft; nothing else is stored', () => withImports({
  'https://blog.example/lemon-drizzle-cake/': { body: page('wordpress-graph.html') },
  'https://blog.example/wp-content/uploads/cake-1200x1200.jpg': { body: PNG, type: 'image/png' }
}, async ({ service, recipeService, fetch }) => {
  const item = await service.importUrl(' https://blog.example/lemon-drizzle-cake/ ')
  assert.equal(item.sourceType, 'url')
  assert.equal(item.sourceUrl, 'https://blog.example/lemon-drizzle-cake/')
  assert.equal(item.draft.name, 'Lemon Drizzle Cake')
  assert.equal(item.draft.sourceUrl, 'https://blog.example/lemon-drizzle-cake/')
  assert.equal(item.draft.ingredients[0].original, '225 g unsalted butter, softened')
  assert.match(item.image, /^\/media\/recipes\/.+\.png$/)
  assert.ok(recipeService.hasImageFile(item.image))
  assert.deepEqual(item.warnings, [])
  assert.equal(fetch.calls[0].options.allowPrivateNetwork, false)
  assert.deepEqual(fetch.calls[1].options.contentTypes, ['image/'])
  assert.equal(recipeService.listRecipes().total ?? recipeService.listRecipes().recipes.length, 0)
}))

test('relative image URLs resolve against the page, and image failures only warn', () => withImports({
  'https://kitchen.example/chili': { body: page('single-recipe.html'), finalUrl: 'https://kitchen.example/recipes/chili' },
  'https://kitchen.example/images/chili.png': { body: Buffer.from('not an image'), type: 'image/png' }
}, async ({ service, fetch }) => {
  const item = await service.importUrl('https://kitchen.example/chili')
  assert.equal(fetch.calls[1].url, 'https://kitchen.example/images/chili.png')
  assert.equal(item.sourceUrl, 'https://kitchen.example/recipes/chili')
  assert.equal(item.image, null)
  assert.deepEqual(item.warnings, ['The recipe image could not be downloaded'])
}))

test('a page without recipe data is 422, and fetch errors pass through', () => withImports({
  'https://site.example/about': { body: page('no-recipe.html') },
  'https://site.example/private': httpError('That address is on a private network.', 422)
}, async ({ service }) => {
  await assert.rejects(service.importUrl('https://site.example/about'), (error) => error.statusCode === 422 && /No recipe data/.test(error.message))
  await assert.rejects(service.importUrl('https://site.example/private'), (error) => error.statusCode === 422)
  await assert.rejects(service.importUrl(''), (error) => error.statusCode === 400)
  await assert.rejects(service.importUrl(42), (error) => error.statusCode === 400)
}))

test('a URL draft warns about a recipe already in the library', () => withImports({
  'https://breakfasts.example/oats': { body: page('nested-main-entity.html') },
  'https://breakfasts.example/oats.webp': { body: PNG, type: 'image/webp' }
}, async ({ service, recipeService }) => {
  recipeService.createRecipe({ name: 'Morning oats', sourceUrl: 'https://breakfasts.example/oats' })
  const item = await service.importUrl('https://breakfasts.example/oats')
  assert.deepEqual(item.warnings, ['Possibly a duplicate of your recipe "Morning oats"'])
}))

test('JSON import adds one recipe, a list, a @graph or text to the library', () => withImports({}, ({ service, recipeService }) => {
  const recipe = (name) => ({ '@context': 'https://schema.org', '@type': 'Recipe', name, recipeIngredient: ['1 egg'], recipeInstructions: 'Cook.' })
  assert.deepEqual(service.importJson(recipe('One')).recipes.map((item) => item.slug), ['one'])
  assert.equal(service.importJson([recipe('Two'), recipe('Three')]).recipes.length, 2)
  assert.equal(service.importJson({ '@graph': [{ '@type': 'WebPage' }, recipe('Four')] }).recipes.length, 1)
  assert.equal(service.importJson(JSON.stringify(recipe('Five'))).recipes.length, 1)
  assert.deepEqual(recipeService.listRecipes({ sort: 'name' }).recipes.map((item) => item.name).sort(), ['Five', 'Four', 'One', 'Three', 'Two'])

  assert.throws(() => service.importJson('{not json'), (error) => error.statusCode === 400)
  assert.throws(() => service.importJson(undefined), (error) => error.statusCode === 400)
  assert.throws(() => service.importJson({ '@type': 'Person' }), (error) => error.statusCode === 422)
  assert.throws(() => service.importJson(Array.from({ length: 501 }, () => recipe('Many'))), (error) => error.statusCode === 422)
}))

test('a JSON recipe that fails validation is skipped with its reason; the rest are added', () => withImports({}, ({ service, recipeService }) => {
  const create = recipeService.createRecipe
  recipeService.createRecipe = (draft, options) => {
    if (draft.name === 'Bad') throw httpError('servings must be at most 100', 400)
    return create(draft, options)
  }
  const result = service.importJson([
    { '@type': 'Recipe', name: 'Good', recipeIngredient: ['1 egg'], recipeInstructions: 'Cook.' },
    { '@type': 'Recipe', name: 'Bad', recipeIngredient: ['1 egg'], recipeInstructions: 'Cook.' }
  ])
  assert.deepEqual(result.recipes.map((item) => item.name), ['Good'])
  assert.deepEqual(result.skipped, [{ name: 'Bad', error: 'servings must be at most 100' }])
}))

test('JSON duplicates are added and flagged, not refused', () => withImports({}, ({ service, recipeService }) => {
  recipeService.createRecipe({ name: 'Pancakes', sourceUrl: 'https://site.example/pancakes' })
  const { recipes: [byUrl] } = service.importJson({ '@type': 'Recipe', name: 'Fluffy pancakes', url: 'https://site.example/pancakes', recipeIngredient: ['1 egg'], recipeInstructions: 'Cook.' })
  assert.deepEqual(byUrl.warnings, ['Possibly a duplicate of your recipe "Pancakes"'])
  const { recipes: [byName] } = service.importJson({ '@type': 'Recipe', name: '  PANCAKES ', recipeIngredient: ['1 egg'], recipeInstructions: 'Cook.' })
  assert.match(byName.warnings[0], /Possibly a duplicate of your recipe "Pancakes"/)
  assert.equal(byName.slug, 'pancakes-2')
}))

test('a Platai export round-trips through a JSON import', () => withImports({}, ({ service, recipeService }) => {
  const original = recipeService.createRecipe({
    name: 'Round Trip',
    description: 'There and back.',
    servings: 3,
    yieldText: '12 dumplings',
    prepMinutes: 20,
    cookMinutes: 10,
    category: 'main',
    cuisine: 'Chinese',
    tags: ['dumplings', 'freezer'],
    rating: 5,
    favourite: true,
    notes: 'Fold tightly.',
    sourceUrl: 'https://site.example/dumplings',
    sourceName: 'Site',
    ingredients: [
      'For the filling:', '250 g pork mince', '2 spring onions, finely chopped', '1-2 tsp soy sauce',
      'For the wrappers:', '24 dumpling wrappers', 'salt to taste', { food: null, note: 'Any dipping sauce' }
    ],
    steps: [{ group: 'Filling', text: 'Mix.' }, { group: 'Filling', text: 'Rest.' }, { group: null, text: 'Fold and steam.' }]
  })
  const exported = recipeService.exportRecipe(original.slug, { notes: true })
  const { recipes: [added] } = service.importJson(JSON.parse(JSON.stringify([exported])))
  assert.deepEqual(added.warnings, ['Possibly a duplicate of your recipe "Round Trip"'])
  const copy = recipeService.getRecipe(added.slug)

  const comparable = (recipe) => {
    const { id, slug, createdAt, updatedAt, ...rest } = recipe
    return rest
  }
  assert.equal(copy.slug, 'round-trip-2')
  assert.deepEqual(comparable(copy), comparable(original))
}))

test('the import routes', () => withImports({
  'https://breakfasts.example/oats': { body: page('nested-main-entity.html') },
  'https://breakfasts.example/oats.webp': { body: PNG, type: 'image/webp' }
}, async ({ routes }) => {
  const created = response()
  await routes.handle(request('POST', { json: { '@type': 'Recipe', name: 'Toast', recipeIngredient: ['2 slices bread'], recipeInstructions: 'Toast it.' } }), created, url('/api/imports/json'))
  assert.equal(created.statusCode, 201)
  assert.deepEqual(JSON.parse(created.body), { recipes: [{ slug: 'toast', name: 'Toast', totalMinutes: null, warnings: [] }], skipped: [] })

  const read = response()
  await routes.handle(request('POST', { url: 'https://breakfasts.example/oats' }), read, url('/api/imports/url'))
  assert.equal(read.statusCode, 200)
  assert.equal(JSON.parse(read.body).import.sourceType, 'url')

  assert.equal(await routes.handle(request('GET'), response(), url('/api/inbox')), false)
  await assert.rejects(routes.handle(request('POST', { url: 'ftp://x' }), response(), url('/api/imports/url')), (error) => error.statusCode === 502 || error.statusCode === 400)
  const wrong = response()
  await routes.handle(request('GET'), wrong, url('/api/imports/json'))
  assert.equal(wrong.statusCode, 405)
}))
