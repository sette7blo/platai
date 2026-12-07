import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'

import { createAiService } from '../src/server/ai/service.js'
import { openDatabase } from '../src/server/db/connection.js'
import { createImportRoutes } from '../src/server/imports/routes.js'
import { createImportService } from '../src/server/imports/service.js'
import { createIngredientService } from '../src/server/ingredients/service.js'
import { createRecipeService } from '../src/server/recipes/service.js'

const KEY = 'xai-test-secret-1234567890'
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16)])
const RECIPE = {
  '@type': 'Recipe',
  name: 'Lemon Rice',
  recipeYield: '4 servings',
  totalTime: 'PT25M',
  recipeIngredient: ['1 cup rice', '2 cups water', '1 lemon, zested'],
  recipeInstructions: ['Rinse the rice.', 'Simmer for 18 minutes.', 'Stir in the zest.']
}

// A local OpenAI-compatible server. `reply(body)` returns
// { status, json } or { delay } for each request; requests are recorded.
async function withAiServer(reply, run) {
  const requests = []
  const server = http.createServer((req, res) => {
    let raw = ''
    req.on('data', (chunk) => { raw += chunk })
    req.on('end', async () => {
      const body = JSON.parse(raw || '{}')
      requests.push({ url: req.url, headers: req.headers, body })
      const answer = await reply(body)
      if (answer.delay) await new Promise((resolve) => setTimeout(resolve, answer.delay))
      res.writeHead(answer.status ?? 200, { 'content-type': 'application/json' })
      res.end(JSON.stringify(answer.json ?? {}))
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const baseUrl = `http://127.0.0.1:${server.address().port}/v1`
  try {
    return await run({ baseUrl, requests })
  } finally {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  }
}

const content = (value) => ({ json: { choices: [{ message: { content: typeof value === 'string' ? value : JSON.stringify(value) } }] } })
const aiConfig = (baseUrl, extra = {}) => ({ enabled: true, baseUrl, apiKey: KEY, textModel: 'text-model', visionModel: 'vision-model', ...extra })

async function withImports(aiService, run) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'platai-ai-'))
  const db = openDatabase(path.join(directory, 'test.db'))
  try {
    const recipeService = createRecipeService(db, { ingredientService: createIngredientService(db), dataDir: directory })
    const service = createImportService({ recipeService, aiService })
    return await run({ service, recipeService, routes: createImportRoutes(service) })
  } finally {
    db.close()
    fs.rmSync(directory, { recursive: true, force: true })
  }
}

function request(method, body, headers = { 'content-type': 'application/json' }) {
  const chunks = body === undefined ? [] : [Buffer.isBuffer(body) ? body : JSON.stringify(body)]
  return Object.assign(Readable.from(chunks), { method, headers })
}

function response() {
  return { statusCode: 200, body: '', writeHead(status) { this.statusCode = status }, end(body = '') { this.body = body } }
}

async function rejects(promise, status, pattern) {
  await assert.rejects(promise, (error) => {
    assert.equal(error.statusCode, status)
    if (pattern) assert.match(error.message, pattern)
    return true
  })
}

test('pasted text becomes a draft through the text model', () => withAiServer(() => content(RECIPE), async ({ baseUrl, requests }) => {
  await withImports(createAiService(aiConfig(baseUrl)), async ({ service }) => {
    const item = await service.importText('Lemon rice. 1 cup rice, 2 cups water...')
    assert.equal(item.sourceType, 'text')
    assert.equal(item.draft.name, 'Lemon Rice')
    assert.equal(item.draft.servings, 4)
    assert.equal(item.draft.totalMinutes, 25)
    assert.deepEqual(item.draft.ingredients.map((line) => line.food), ['rice', 'water', 'lemon'])
    assert.equal(item.draft.steps.length, 3)
  })
  const [sent] = requests
  assert.equal(sent.url, '/v1/chat/completions')
  assert.equal(sent.headers.authorization, `Bearer ${KEY}`)
  assert.equal(sent.body.model, 'text-model')
  assert.deepEqual(sent.body.response_format, { type: 'json_object' })
  assert.equal(sent.body.messages[0].role, 'system')
  assert.equal(sent.body.messages[1].content, 'Lemon rice. 1 cup rice, 2 cups water...')
}))

test('a photo goes to the vision model as a data URL and is not kept', () => withAiServer(() => content('```json\n' + JSON.stringify(RECIPE) + '\n```'), async ({ baseUrl, requests }) => {
  await withImports(createAiService(aiConfig(baseUrl)), async ({ routes }) => {
    const res = response()
    await routes.handle(request('POST', PNG, { 'content-type': 'image/png' }), res, new URL('http://platai.test/api/imports/photo'))
    assert.equal(res.statusCode, 200)
    const item = JSON.parse(res.body).import
    assert.equal(item.sourceType, 'photo')
    assert.equal(item.draft.name, 'Lemon Rice')
    assert.equal(item.image, null)
  })
  const [sent] = requests
  assert.equal(sent.body.model, 'vision-model')
  const image = sent.body.messages[1].content.find((part) => part.type === 'image_url')
  assert.equal(image.image_url.url, `data:image/png;base64,${PNG.toString('base64')}`)
}))

test('AI that is off or has no vision model answers 503 without calling out', () => withAiServer(() => content(RECIPE), async ({ baseUrl, requests }) => {
  await withImports(createAiService(aiConfig(baseUrl, { enabled: false })), async ({ service }) => {
    await rejects(service.importText('a recipe'), 503, /AI/)
    await rejects(service.importPhoto(PNG), 503)
  })
  await withImports(null, async ({ service }) => {
    await rejects(service.importText('a recipe'), 503)
  })
  await withImports(createAiService(aiConfig(baseUrl, { visionModel: '' })), async ({ service }) => {
    await rejects(service.importPhoto(PNG), 503, /vision/)
  })
  assert.equal(requests.length, 0)
}))

test('input is checked before anything is sent', () => withAiServer(() => content(RECIPE), async ({ baseUrl, requests }) => {
  await withImports(createAiService(aiConfig(baseUrl)), async ({ service }) => {
    await rejects(service.importText('   '), 400, /text/)
    await rejects(service.importText('x'.repeat(20001)), 400, /20000/)
    await rejects(service.importPhoto(Buffer.from('not an image at all')), 400, /JPEG, PNG or WebP/)
  })
  assert.equal(requests.length, 0)
}))

test('an answer that is not a recipe is refused', () => withAiServer(() => content({ error: 'not a recipe' }), async ({ baseUrl }) => {
  await withImports(createAiService(aiConfig(baseUrl)), async ({ service }) => {
    await rejects(service.importText('the weather today'), 422, /No recipe/)
  })
}))

test('unreadable answers, provider errors and a refused key are clear and never show the key', () => {
  const replies = [
    content('Sure! Here is your recipe.'),
    { status: 500, json: { error: { message: `upstream failed for key ${KEY}` } } },
    { status: 401, json: { error: { message: `Incorrect API key provided: ${KEY}` } } },
    { status: 404, json: { error: { message: 'The model text-model does not exist' } } },
    { status: 403, json: { code: 'permission-denied', error: "I'm sorry, I can't help with that request." } },
    { status: 403, json: {} }
  ]
  return withAiServer(() => replies.shift(), async ({ baseUrl }) => {
    const ai = createAiService(aiConfig(baseUrl))
    await rejects(ai.structureRecipeText('a recipe'), 502, /could not be read/)
    for (const pattern of [/500/, /API key/, /404: The model text-model does not exist/, /declined the request: I'm sorry/, /API key/]) {
      await assert.rejects(ai.structureRecipeText('a recipe'), (error) => {
        assert.equal(error.statusCode, 502)
        assert.match(error.message, pattern)
        assert.ok(!error.message.includes(KEY))
        assert.ok(!error.message.includes('xai-test'))
        return true
      })
    }
  })
})

test('a slow service times out and an unreachable one is reported', async () => {
  await withAiServer(() => ({ delay: 300, ...content(RECIPE) }), async ({ baseUrl }) => {
    const { createAiClient } = await import('../src/server/ai/client.js')
    const client = createAiClient({ baseUrl, apiKey: KEY, timeoutMs: 50 })
    await rejects(client.chatJson({ model: 'm', messages: [] }), 504, /in time/)
  })
  const ai = createAiService(aiConfig('http://127.0.0.1:1/v1'))
  await rejects(ai.structureRecipeText('a recipe'), 502, /could not be reached/)
})

test('the text route', () => withAiServer(() => content(RECIPE), async ({ baseUrl }) => {
  await withImports(createAiService(aiConfig(baseUrl)), async ({ routes }) => {
    const res = response()
    await routes.handle(request('POST', { text: 'Lemon rice' }), res, new URL('http://platai.test/api/imports/text'))
    assert.equal(res.statusCode, 200)
    assert.equal(JSON.parse(res.body).import.draft.name, 'Lemon Rice')
    const wrong = response()
    await routes.handle(request('GET'), wrong, new URL('http://platai.test/api/imports/text'))
    assert.equal(wrong.statusCode, 405)
  })
}))

test('reasoning effort goes only with the text model; the timeout setting is applied', async () => {
  await withAiServer(() => content(RECIPE), async ({ baseUrl, requests }) => {
    const tuned = createAiService(aiConfig(baseUrl, { reasoningEffort: 'low' }))
    await tuned.structureRecipeText('a recipe')
    await tuned.structureRecipePhoto({ data: PNG, mediaType: 'image/png' })
    await createAiService(aiConfig(baseUrl)).structureRecipeText('a recipe')
    assert.equal(requests[0].body.model, 'text-model')
    assert.equal(requests[0].body.reasoning_effort, 'low')
    assert.equal(requests[1].body.model, 'vision-model')
    assert.equal('reasoning_effort' in requests[1].body, false)
    assert.equal('reasoning_effort' in requests[2].body, false)
  })
  const { TIMEOUT_MS } = await import('../src/server/ai/client.js')
  assert.equal(TIMEOUT_MS, 300_000)
  await withAiServer(() => ({ delay: 300, ...content(RECIPE) }), async ({ baseUrl }) => {
    const slow = createAiService(aiConfig(baseUrl, { timeoutSeconds: 0.05 }))
    await rejects(slow.structureRecipeText('a recipe'), 504, /in time/)
  })
})
