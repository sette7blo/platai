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

async function withInbox(sites, run) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'platai-inbox-'))
  const db = openDatabase(path.join(directory, 'test.db'))
  try {
    const recipeService = createRecipeService(db, { ingredientService: createIngredientService(db), dataDir: directory })
    const fetch = fakeFetch(sites)
    const service = createImportService(db, { recipeService, fetch })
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

test('a URL import reads the JSON-LD, downloads the image and creates an inbox item', () => withInbox({
  'https://blog.example/lemon-drizzle-cake/': { body: page('wordpress-graph.html') },
  'https://blog.example/wp-content/uploads/cake-1200x1200.jpg': { body: PNG, type: 'image/png' }
}, async ({ service, fetch }) => {
  const item = await service.importUrl(' https://blog.example/lemon-drizzle-cake/ ')
  assert.equal(item.sourceType, 'url')
  assert.equal(item.status, 'pending')
  assert.equal(item.sourceUrl, 'https://blog.example/lemon-drizzle-cake/')
  assert.equal(item.draft.name, 'Lemon Drizzle Cake')
  assert.equal(item.draft.sourceUrl, 'https://blog.example/lemon-drizzle-cake/')
  assert.equal(item.draft.ingredients[0].original, '225 g unsalted butter, softened')
  assert.match(item.image, /^\/media\/recipes\/.+\.png$/)
  assert.deepEqual(item.warnings, [])
  assert.equal(fetch.calls[0].options.allowPrivateNetwork, false)
  assert.deepEqual(fetch.calls[1].options.contentTypes, ['image/'])
  assert.deepEqual(service.listItems().map((entry) => entry.id), [item.id])
}))

test('relative image URLs resolve against the page, and image failures only warn', () => withInbox({
  'https://kitchen.example/chili': { body: page('single-recipe.html'), finalUrl: 'https://kitchen.example/recipes/chili' },
  'https://kitchen.example/images/chili.png': { body: Buffer.from('not an image'), type: 'image/png' }
}, async ({ service, fetch }) => {
  const item = await service.importUrl('https://kitchen.example/chili')
  assert.equal(fetch.calls[1].url, 'https://kitchen.example/images/chili.png')
  assert.equal(item.sourceUrl, 'https://kitchen.example/recipes/chili')
  assert.equal(item.image, null)
  assert.deepEqual(item.warnings, ['The recipe image could not be downloaded'])
}))

test('a page without recipe data is 422, and fetch errors pass through', () => withInbox({
  'https://site.example/about': { body: page('no-recipe.html') },
  'https://site.example/private': httpError('That address is on a private network.', 422)
}, async ({ service }) => {
  await assert.rejects(service.importUrl('https://site.example/about'), (error) => error.statusCode === 422 && /No recipe data/.test(error.message))
  await assert.rejects(service.importUrl('https://site.example/private'), (error) => error.statusCode === 422)
  await assert.rejects(service.importUrl(''), (error) => error.statusCode === 400)
  await assert.rejects(service.importUrl(42), (error) => error.statusCode === 400)
  assert.deepEqual(service.listItems(), [])
}))

test('JSON import takes one recipe, a list, a @graph or text', () => withInbox({}, ({ service }) => {
  const recipe = (name) => ({ '@context': 'https://schema.org', '@type': 'Recipe', name, recipeIngredient: ['1 egg'], recipeInstructions: 'Cook.' })
  assert.equal(service.importJson(recipe('One')).length, 1)
  assert.equal(service.importJson([recipe('Two'), recipe('Three')]).length, 2)
  assert.equal(service.importJson({ '@graph': [{ '@type': 'WebPage' }, recipe('Four')] }).length, 1)
  assert.equal(service.importJson(JSON.stringify(recipe('Five'))).length, 1)
  assert.deepEqual(service.listItems().map((item) => item.draft.name).sort(), ['Five', 'Four', 'One', 'Three', 'Two'])
  assert.ok(service.listItems().every((item) => item.sourceType === 'json'))

  assert.throws(() => service.importJson('{not json'), (error) => error.statusCode === 400)
  assert.throws(() => service.importJson(undefined), (error) => error.statusCode === 400)
  assert.throws(() => service.importJson({ '@type': 'Person' }), (error) => error.statusCode === 422)
  assert.throws(() => service.importJson(Array.from({ length: 501 }, () => recipe('Many'))), (error) => error.statusCode === 422)
}))

test('duplicates of recipes and pending items are flagged, not refused', () => withInbox({}, ({ service, recipeService }) => {
  recipeService.createRecipe({ name: 'Pancakes', sourceUrl: 'https://site.example/pancakes' })
  const [byUrl] = service.importJson({ '@type': 'Recipe', name: 'Fluffy pancakes', url: 'https://site.example/pancakes', recipeIngredient: ['1 egg'], recipeInstructions: 'Cook.' })
  assert.deepEqual(byUrl.warnings, ['Possibly a duplicate of the recipe "Pancakes"'])

  const [byName] = service.importJson({ '@type': 'Recipe', name: '  PANCAKES ', recipeIngredient: ['1 egg'], recipeInstructions: 'Cook.' })
  assert.deepEqual(byName.warnings, ['Possibly a duplicate of the recipe "Pancakes"'])

  const [first] = service.importJson({ '@type': 'Recipe', name: 'Waffles', recipeIngredient: ['1 egg'], recipeInstructions: 'Cook.' })
  assert.deepEqual(first.warnings, [])
  const [second] = service.importJson({ '@type': 'Recipe', name: 'waffles', recipeIngredient: ['1 egg'], recipeInstructions: 'Cook.' })
  assert.deepEqual(second.warnings, ['Possibly a duplicate of the inbox item "Waffles"'])
  assert.equal(service.listItems().length, 4)
}))

test('drafts can be edited, discarded, restored and approved', () => withInbox({}, ({ service, recipeService }) => {
  const [item] = service.importJson({ '@type': 'Recipe', name: 'Draft', recipeIngredient: ['2 cups rice'], recipeInstructions: 'Boil.' })
  const edited = service.updateItem(item.id, { draft: { ...item.draft, name: 'Rice', tags: ['side'] } })
  assert.equal(edited.draft.name, 'Rice')

  service.discardItem(item.id)
  assert.deepEqual(service.listItems(), [])
  assert.equal(service.listItems({ status: 'discarded' })[0].id, item.id)
  assert.ok(service.getItem(item.id).discardedAt)
  assert.equal(service.updateItem(item.id, { status: 'pending' }).discardedAt, null)

  assert.throws(() => service.updateItem(item.id, { draft: 'text' }), (error) => error.statusCode === 400)
  assert.throws(() => service.updateItem(item.id, { status: 'approved' }), (error) => error.statusCode === 400)
  assert.throws(() => service.listItems({ status: 'all' }), (error) => error.statusCode === 400)

  const recipe = service.approveItem(item.id)
  assert.equal(recipe.name, 'Rice')
  assert.deepEqual(recipe.tags, ['side'])
  assert.deepEqual(recipe.ingredients.map((line) => [line.quantity, line.unit, line.food]), [[2, 'cup', 'rice']])
  assert.equal(recipeService.getRecipe(recipe.slug).name, 'Rice')
  assert.throws(() => service.getItem(item.id), (error) => error.statusCode === 404)
}))

test('approval validates the draft and keeps the item when it fails', () => withInbox({}, ({ service }) => {
  const [item] = service.importJson({ '@type': 'Recipe', name: 'Bad', recipeIngredient: ['1 egg'] })
  service.updateItem(item.id, { draft: { ...item.draft, rating: 9 } })
  assert.throws(() => service.approveItem(item.id), (error) => error.statusCode === 400 && /rating/.test(error.message))
  assert.equal(service.getItem(item.id).status, 'pending')
}))

test('an approved URL import keeps its image', () => withInbox({
  'https://breakfasts.example/oats': { body: page('nested-main-entity.html') },
  'https://breakfasts.example/oats.webp': { body: PNG, type: 'image/webp' }
}, async ({ service }) => {
  const item = await service.importUrl('https://breakfasts.example/oats')
  const recipe = service.approveItem(item.id)
  assert.equal(recipe.image, item.image)
  assert.equal(recipe.sourceUrl, 'https://breakfasts.example/oats')
}))

test('discarded items are purged after 30 days and stop holding their image', () => withInbox({
  'https://breakfasts.example/oats': { body: page('nested-main-entity.html') },
  'https://breakfasts.example/oats.webp': { body: PNG, type: 'image/webp' }
}, async ({ db, service }) => {
  const item = await service.importUrl('https://breakfasts.example/oats')
  const [kept] = service.importJson({ '@type': 'Recipe', name: 'Recent' })
  assert.deepEqual(service.listImageUrls(), [item.image])
  service.discardItem(item.id)
  service.discardItem(kept.id)
  assert.equal(service.purgeDiscarded(), 0)
  db.prepare("UPDATE inbox SET discarded_at = datetime('now', '-31 days') WHERE id = ?").run(item.id)
  assert.equal(service.purgeDiscarded(), 1)
  assert.deepEqual(service.listImageUrls(), [])
  assert.equal(service.getItem(kept.id).status, 'discarded')
}))

test('a Platai export round-trips through import and approval', () => withInbox({}, ({ service, recipeService }) => {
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
  const [item] = service.importJson(JSON.parse(JSON.stringify([exported])))
  assert.deepEqual(item.warnings, ['Possibly a duplicate of the recipe "Round Trip"'])
  const copy = service.approveItem(item.id)

  const comparable = (recipe) => {
    const { id, slug, createdAt, updatedAt, ...rest } = recipe
    return rest
  }
  assert.equal(copy.slug, 'round-trip-2')
  assert.deepEqual(comparable(copy), comparable(original))
}))

test('the inbox routes', () => withInbox({}, async ({ routes }) => {
  const created = response()
  await routes.handle(request('POST', { json: { '@type': 'Recipe', name: 'Toast', recipeIngredient: ['2 slices bread'] } }), created, url('/api/imports/json'))
  assert.equal(created.statusCode, 201)
  const [item] = JSON.parse(created.body).items

  const list = response()
  await routes.handle(request('GET'), list, url('/api/inbox'))
  assert.equal(JSON.parse(list.body).items.length, 1)

  const patched = response()
  await routes.handle(request('PATCH', { draft: { ...item.draft, name: 'Cheese Toast' } }), patched, url(`/api/inbox/${item.id}`))
  assert.equal(JSON.parse(patched.body).item.draft.name, 'Cheese Toast')

  const approved = response()
  await routes.handle(request('POST'), approved, url(`/api/inbox/${item.id}/approve`))
  assert.equal(approved.statusCode, 201)
  assert.equal(JSON.parse(approved.body).recipe.slug, 'cheese-toast')

  const [other] = JSON.parse((await (async () => {
    const res = response()
    await routes.handle(request('POST', { json: { '@type': 'Recipe', name: 'Jam' } }), res, url('/api/imports/json'))
    return res
  })()).body).items
  const deleted = response()
  await routes.handle(request('DELETE'), deleted, url(`/api/inbox/${other.id}`))
  assert.equal(deleted.statusCode, 204)
  const discarded = response()
  await routes.handle(request('GET'), discarded, url('/api/inbox?status=discarded'))
  assert.equal(JSON.parse(discarded.body).items[0].id, other.id)

  await assert.rejects(routes.handle(request('GET'), response(), url('/api/inbox/999')), (error) => error.statusCode === 404)
  await assert.rejects(routes.handle(request('POST', { url: 'ftp://x' }), response(), url('/api/imports/url')), (error) => error.statusCode === 502 || error.statusCode === 400)
  const wrong = response()
  await routes.handle(request('GET'), wrong, url('/api/imports/json'))
  assert.equal(wrong.statusCode, 405)
}))
