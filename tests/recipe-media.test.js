import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { createApp } from '../src/server/app.js'
import { loadConfig } from '../src/server/config/config.js'
import { openDatabase } from '../src/server/db/connection.js'
import { mediaRoot, sniffImageType, sweepOrphanedImages } from '../src/server/recipes/media.js'

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)])
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32, 2)])
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(32, 3)])

async function withApp(run) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'platai-media-'))
  const log = console.log
  console.log = () => {}
  const db = openDatabase(path.join(directory, 'test.db'))
  console.log = log
  const config = loadConfig({ PLATAI_DATA_DIR: directory })
  const server = createApp({ config, db, clientDist: path.join(directory, 'missing') })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  const api = async (method, pathname, body, type = 'application/json') => {
    const response = await fetch(`${base}${pathname}`, {
      method,
      headers: body === undefined ? {} : { 'content-type': type },
      body: body === undefined ? undefined : type === 'application/json' ? JSON.stringify(body) : body
    })
    const text = await response.text()
    return { status: response.status, headers: response.headers, json: text && response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null, text }
  }
  try {
    await api('POST', '/api/recipes', { name: 'Toast' })
    return await run({ api, base, directory, server })
  } finally {
    await new Promise((resolve) => server.close(resolve))
    db.close()
    fs.rmSync(directory, { recursive: true, force: true })
  }
}

test('image types are checked by their bytes', () => {
  assert.equal(sniffImageType(PNG), 'image/png')
  assert.equal(sniffImageType(JPEG), 'image/jpeg')
  assert.equal(sniffImageType(WEBP), 'image/webp')
  assert.equal(sniffImageType(Buffer.from('GIF89a......')), null)
  assert.equal(sniffImageType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null)
  assert.equal(sniffImageType(Buffer.from([0x89, 0x50])), null)
})

test('an uploaded image is stored, served and replaced', () => withApp(async ({ api, directory }) => {
  const first = await api('POST', '/api/recipes/toast/image', PNG, 'image/png')
  assert.equal(first.status, 200)
  const image = first.json.recipe.image
  assert.match(image, /^\/media\/recipes\/[a-z0-9]+-[0-9a-f]{16}\.png$/)
  assert.ok(fs.existsSync(path.join(mediaRoot(directory), path.basename(image))))

  const file = await api('GET', image)
  assert.equal(file.status, 200)
  assert.equal(file.headers.get('content-type'), 'image/png')
  assert.match(file.headers.get('cache-control'), /immutable/)
  assert.equal(file.headers.get('x-content-type-options'), 'nosniff')

  // The declared type does not matter; the bytes do.
  const second = await api('POST', '/api/recipes/toast/image', JPEG, 'image/png')
  assert.match(second.json.recipe.image, /\.jpg$/)
  assert.notEqual(second.json.recipe.image, image)

  const removed = await api('DELETE', '/api/recipes/toast/image')
  assert.equal(removed.json.recipe.image, null)
  assert.equal((await api('GET', '/api/recipes/toast')).json.recipe.image, null)
}))

test('uploads that are not images, empty or too large are refused', () => withApp(async ({ api }) => {
  assert.equal((await api('POST', '/api/recipes/toast/image', Buffer.from('<svg></svg>'), 'image/svg+xml')).status, 415)
  assert.equal((await api('POST', '/api/recipes/toast/image', Buffer.from('hello'), 'image/jpeg')).status, 415)
  assert.equal((await api('POST', '/api/recipes/toast/image', Buffer.alloc(0), 'image/jpeg')).status, 400)
  const big = Buffer.concat([JPEG, Buffer.alloc(10 * 1024 * 1024)])
  assert.equal((await api('POST', '/api/recipes/toast/image', big, 'image/jpeg')).status, 413)
  assert.equal((await api('POST', '/api/recipes/missing/image', PNG, 'image/png')).status, 404)
  assert.equal((await api('PUT', '/api/recipes/toast/image', PNG, 'image/png')).status, 405)
  assert.equal((await api('GET', '/api/recipes/toast')).json.recipe.image, null)
}))

test('a failed upload leaves other recipe changes in place', () => withApp(async ({ api }) => {
  await api('PATCH', '/api/recipes/toast', { rating: 5 })
  assert.equal((await api('POST', '/api/recipes/toast/image', Buffer.from('nope'), 'image/png')).status, 415)
  assert.equal((await api('GET', '/api/recipes/toast')).json.recipe.rating, 5)
}))

test('media paths outside stored names are refused', () => withApp(async ({ api, base, directory }) => {
  fs.mkdirSync(mediaRoot(directory), { recursive: true })
  fs.writeFileSync(path.join(mediaRoot(directory), 'notes.txt'), 'secret')
  const paths = [
    '/media/recipes/notes.txt',
    '/media/recipes/../../test.db',
    '/media/recipes/%2e%2e%2ftest.db',
    '/media/recipes/..%2F..%2Ftest.db',
    '/media/recipes/',
    '/media/recipes/abc-0123456789abcdef.png'
  ]
  for (const pathname of paths) {
    const response = await fetch(`${base}${pathname}`)
    assert.equal(response.status, 404, pathname)
    assert.ok(!(await response.text()).includes('secret'))
  }
  assert.equal((await api('POST', '/media/recipes/x.png', PNG, 'image/png')).status, 405)
}))

test('the sweep deletes only unreferenced stored images past the grace period', () => withApp(async ({ api, directory, server }) => {
  const kept = (await api('POST', '/api/recipes/toast/image', PNG, 'image/png')).json.recipe.image
  await api('POST', '/api/recipes', { name: 'Jam' })
  const replaced = (await api('POST', '/api/recipes/jam/image', JPEG, 'image/jpeg')).json.recipe.image
  await api('POST', '/api/recipes/jam/image', WEBP, 'image/webp')

  const root = mediaRoot(directory)
  fs.writeFileSync(path.join(root, 'keep-me.txt'), 'not an upload')
  fs.mkdirSync(path.join(root, 'abc-0123456789abcdef.png'))

  assert.deepEqual(server.sweepMedia(), [])
  const later = Date.now() + 25 * 60 * 60 * 1000
  assert.deepEqual(server.sweepMedia({ now: later }), [path.basename(replaced)])
  assert.ok(fs.existsSync(path.join(root, path.basename(kept))))
  assert.ok(fs.existsSync(path.join(root, 'keep-me.txt')))
  assert.equal((await api('GET', kept)).status, 200)

  assert.deepEqual(sweepOrphanedImages(path.join(directory, 'nowhere'), []), [])
}))
