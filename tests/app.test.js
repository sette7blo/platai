import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { createApp } from '../src/server/app.js'
import { loadConfig } from '../src/server/config/config.js'
import { openDatabase } from '../src/server/db/connection.js'

async function withApp(run) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'platai-app-'))
  const log = console.log
  console.log = () => {}
  const db = openDatabase(path.join(directory, 'test.db'))
  console.log = log
  const server = createApp({ config: loadConfig({}), db, clientDist: path.join(directory, 'missing') })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  try {
    return await run(base)
  } finally {
    await new Promise((resolve) => server.close(resolve))
    db.close()
    fs.rmSync(directory, { recursive: true, force: true })
  }
}

test('capabilities are served without a key', async () => {
  await withApp(async (base) => {
    const response = await fetch(`${base}/api/capabilities`)
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), { ai: false, aiVision: false, aiImage: false })
  })
})

test('the running version is served', async () => {
  await withApp(async (base) => {
    assert.deepEqual(await (await fetch(`${base}/api/version`)).json(), { version: 'dev' })
  })
})

test('unknown API routes are a JSON 404', async () => {
  await withApp(async (base) => {
    const response = await fetch(`${base}/api/nothing-here`)
    assert.equal(response.status, 404)
    assert.deepEqual(await response.json(), { error: 'Not found' })
  })
})

test('an API key created through the API authenticates later requests', async () => {
  await withApp(async (base) => {
    const created = await fetch(`${base}/api/api-keys`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Omarchy' })
    })
    assert.equal(created.status, 201)
    const { key } = await created.json()
    assert.match(key, /^platai_/)

    const current = await fetch(`${base}/api/api-keys/current`, { headers: { authorization: `Bearer ${key}` } })
    assert.equal(current.status, 200)
    assert.equal((await current.json()).apiKey.name, 'Omarchy')

    const wrong = await fetch(`${base}/api/capabilities`, { headers: { authorization: 'Bearer platai_wrong' } })
    assert.equal(wrong.status, 401)
  })
})

test('cross-site browser writes are refused', async () => {
  await withApp(async (base) => {
    const response = await fetch(`${base}/api/api-keys`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'sec-fetch-site': 'cross-site' },
      body: JSON.stringify({ name: 'x' })
    })
    assert.equal(response.status, 403)
  })
})

test('deliberate upstream errors keep their message', async () => {
  await withApp(async (base) => {
    const response = await fetch(`${base}/api/imports/url`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: 'http://platai-test.invalid/recipe' })
    })
    assert.equal(response.status, 502)
    assert.deepEqual(await response.json(), { error: 'The site could not be reached' })
  })
})
