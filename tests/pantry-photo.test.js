import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { createAiService } from '../src/server/ai/service.js'
import { readPantryAnswer } from '../src/server/chef/pantry-photo.js'
import { createChefService } from '../src/server/chef/service.js'
import { openDatabase } from '../src/server/db/connection.js'
import { createIngredientService } from '../src/server/ingredients/service.js'
import { createPantryService } from '../src/server/pantry/service.js'

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64)])

// A fake OpenAI-compatible service answering every chat with `answer`.
async function withAi(answer, run) {
  const requests = []
  const server = http.createServer((req, res) => {
    let raw = ''
    req.on('data', (chunk) => { raw += chunk })
    req.on('end', () => {
      requests.push(JSON.parse(raw))
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) } }] }))
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    return await run({ baseUrl: `http://127.0.0.1:${server.address().port}/v1`, requests })
  } finally {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  }
}

function withPantry(run, { baseUrl = 'http://127.0.0.1:9/v1', visionModel = 'vision-model' } = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'platai-pantry-photo-'))
  const db = openDatabase(path.join(directory, 'test.db'))
  const finish = () => {
    db.close()
    fs.rmSync(directory, { recursive: true, force: true })
  }
  try {
    const ingredientService = createIngredientService(db)
    const pantryService = createPantryService(db, { ingredientService })
    const aiService = createAiService({ enabled: true, baseUrl, apiKey: 'k', textModel: 'text-model', visionModel, imageModel: '' })
    const chef = createChefService({ aiService, pantryService })
    const result = run({ chef, pantryService })
    if (result instanceof Promise) return result.finally(finish)
    finish()
    return result
  } catch (problem) {
    finish()
    throw problem
  }
}

test('a pantry photo becomes lines to review, matched to the pantry and never written', () => withAi({
  items: [
    { food: 'Chickpeas', quantity: 3, unit: 'cans' },
    { food: 'large eggs', quantity: 6, unit: null },
    { food: 'olive oil', quantity: 1, unit: 'bottle' },
    { food: 'rice', quantity: 0.5, unit: null },
    { food: 'Eggs', quantity: 2, unit: null },
    { food: '  ', quantity: 1 },
    { food: 'peanut butter', quantity: 1, unit: 'jar' }
  ]
}, async ({ baseUrl, requests }) => {
  await withPantry(async ({ chef, pantryService }) => {
    pantryService.addItem({ text: '2 l olive oil' })
    const { items } = await chef.pantryPhoto(JPEG)
    assert.deepEqual(items.map((item) => item.text), ['3 cans Chickpeas', '6 large eggs', 'olive oil', 'rice', '1 jar peanut butter'])
    assert.deepEqual(items.map((item) => item.food), ['Chickpea', 'egg', 'olive oil', 'rice', 'peanut butter'])
    assert.equal(items[2].inPantry.quantity, 2)
    assert.equal(items[0].inPantry, null)
    assert.equal(pantryService.listItems().length, 1)
    const [request] = requests
    assert.equal(request.model, 'vision-model')
    assert.match(request.messages[1].content[1].image_url.url, /^data:image\/jpeg;base64,/)
  }, { baseUrl })
}))

test('a pantry photo is refused without a vision model, when it is not an image or holds no food', async () => {
  await withPantry(async ({ chef }) => {
    await assert.rejects(chef.pantryPhoto(JPEG), (error) => error.statusCode === 503)
  }, { visionModel: '' })
  await withPantry(async ({ chef }) => {
    await assert.rejects(chef.pantryPhoto(Buffer.from('not a photo')), (error) => error.statusCode === 400)
    await assert.rejects(chef.pantryPhoto(Buffer.alloc(0)), (error) => error.statusCode === 400)
  })
  await withAi({ items: [] }, ({ baseUrl }) => withPantry(async ({ chef }) => {
    await assert.rejects(chef.pantryPhoto(JPEG), (error) => error.statusCode === 422)
  }, { baseUrl }))
  await withAi({ nothing: true }, ({ baseUrl }) => withPantry(async ({ chef }) => {
    await assert.rejects(chef.pantryPhoto(JPEG), (error) => error.statusCode === 502)
  }, { baseUrl }))
})

test('readPantryAnswer keeps at most 60 foods', () => {
  const answer = Array.from({ length: 80 }, (_, index) => ({ food: `food ${index}` }))
  const items = readPantryAnswer(answer, (names) => names.map((name) => ({ food: name, item: null })))
  assert.equal(items.length, 60)
})

test('readPantryAnswer keeps a weight or volume printed on the label', () => {
  const answer = [
    { food: 'frozen broccoli', quantity: 500, unit: 'g' },
    { food: 'rice', quantity: 1.5, unit: 'kg' },
    { food: 'olive oil', quantity: 750, unit: 'ml' },
    { food: 'milk', quantity: 1, unit: 'L' },
    { food: 'flour', quantity: -2, unit: 'kg' },
    { food: 'sugar', quantity: 200000, unit: 'g' },
    { food: 'honey', quantity: 340, unit: 'oz' }
  ]
  const items = readPantryAnswer(answer, (names) => names.map((name) => ({ food: name, item: null })))
  assert.deepEqual(items.map((item) => item.text), ['500 g frozen broccoli', '1.5 kg rice', '750 ml olive oil', '1 l milk', 'flour', 'sugar', 'honey'])
})

test('pantry batch adds every line or none', () => withPantry(({ pantryService }) => {
  pantryService.addItem({ text: '2 cans chickpeas' })
  const result = pantryService.addItems({ items: [{ text: '3 cans chickpeas' }, { text: '6 eggs' }, { text: 'olive oil' }] })
  assert.equal(result.created, 2)
  assert.equal(result.items[0].quantity, 5)
  assert.equal(pantryService.listItems().length, 3)
  assert.throws(() => pantryService.addItems({ items: [{ text: 'rice' }, { text: '' }] }), (error) => error.statusCode === 400 && /^Item 2:/.test(error.message))
  assert.equal(pantryService.listItems().length, 3)
  assert.throws(() => pantryService.addItems({ items: [] }), (error) => error.statusCode === 400)
  assert.throws(() => pantryService.addItems({ items: Array.from({ length: 101 }, () => ({ text: 'salt' })) }), (error) => error.statusCode === 400)
}))
