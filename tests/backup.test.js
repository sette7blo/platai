import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { gunzipSync, gzipSync } from 'node:zlib'

import { createApp } from '../src/server/app.js'
import { loadConfig } from '../src/server/config/config.js'
import { openDatabase } from '../src/server/db/connection.js'
import { MIGRATIONS, runMigrations } from '../src/server/db/migrations.js'

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16, 7)])

function quiet(run) {
  const log = console.log
  console.log = () => {}
  try {
    return run()
  } finally {
    console.log = log
  }
}

async function withApp(run) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'platai-backup-'))
  const db = quiet(() => openDatabase(path.join(directory, 'platai.db')))
  const server = createApp({ config: loadConfig({ PLATAI_DATA_DIR: directory }), db, clientDist: path.join(directory, 'missing') })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  const api = async (method, pathname, body) => {
    const response = await fetch(`${base}${pathname}`, {
      method,
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    })
    return { status: response.status, json: await response.json().catch(() => null) }
  }
  const backup = async () => Buffer.from(await (await fetch(`${base}/api/backup`)).arrayBuffer())
  const restore = async (archive, headers = {}) => {
    const response = await fetch(`${base}/api/backup/restore`, {
      method: 'POST',
      headers: { 'content-type': 'application/vnd.platai.backup', 'x-platai-restore-confirm': 'replace', ...headers },
      body: archive
    })
    return { status: response.status, json: await response.json() }
  }
  try {
    return await quiet(() => run({ api, backup, restore, base, db, directory }))
  } finally {
    await new Promise((resolve) => server.close(resolve))
    db.close()
    fs.rmSync(directory, { recursive: true, force: true })
  }
}

// An archive around a database file built by the test.
function archiveFrom(build, { manifest = {}, media = [] } = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'platai-archive-'))
  const file = path.join(directory, 'source.db')
  try {
    const db = new DatabaseSync(file)
    build(db)
    db.close()
    return gzipSync(JSON.stringify({
      format: 'platai-backup',
      version: 1,
      createdAt: new Date().toISOString(),
      migration: 1,
      ...manifest,
      database: fs.readFileSync(file).toString('base64'),
      media: media.map((entry) => ({ path: entry.path, data: Buffer.from(entry.data).toString('base64') }))
    }))
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
}

async function seed(api) {
  await api('PATCH', '/api/profile', { displayName: 'Home', unitSystem: 'us' })
  await api('POST', '/api/recipes', { name: 'Soup', ingredients: ['2 onions'], tags: ['winter'] })
}

test('a backup is a streamed, uncached archive with a manifest, the database and media', () => withApp(async ({ api, base }) => {
  await seed(api)
  const image = (await fetch(`${base}/api/recipes/soup/image`, { method: 'POST', headers: { 'content-type': 'image/png' }, body: PNG }).then((r) => r.json())).recipe.image
  const response = await fetch(`${base}/api/backup`)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.match(response.headers.get('content-disposition'), /^attachment; filename="platai-backup-\d{4}-\d{2}-\d{2}\.platai"$/)
  const archive = JSON.parse(gunzipSync(Buffer.from(await response.arrayBuffer())).toString())
  assert.equal(archive.format, 'platai-backup')
  assert.equal(archive.version, 1)
  assert.equal(archive.migration, Math.max(...MIGRATIONS.map((migration) => migration.version)))
  assert.ok(Date.parse(archive.createdAt))
  assert.equal(Buffer.from(archive.database, 'base64').subarray(0, 15).toString(), 'SQLite format 3')
  assert.deepEqual(archive.media.map((entry) => `/media/${entry.path}`), [image])
}))

test('restore brings back data and media, after a safety backup', () => withApp(async ({ api, backup, restore, base, directory }) => {
  await seed(api)
  const image = (await fetch(`${base}/api/recipes/soup/image`, { method: 'POST', headers: { 'content-type': 'image/png' }, body: PNG }).then((r) => r.json())).recipe.image
  const archive = await backup()

  await api('DELETE', '/api/recipes/soup')
  await api('PATCH', '/api/profile', { displayName: 'Changed' })
  await api('POST', '/api/recipes', { name: 'Newer' })
  fs.rmSync(path.join(directory, 'media'), { recursive: true, force: true })

  const result = await restore(archive)
  assert.equal(result.status, 200, JSON.stringify(result.json))
  assert.equal(result.json.restored, true)
  assert.equal(result.json.mediaFiles, 1)
  assert.match(result.json.safetyBackup, /^platai-before-restore-.+\.platai$/)
  assert.ok(fs.existsSync(path.join(directory, 'backups', result.json.safetyBackup)))

  assert.equal((await api('GET', '/api/profile')).json.profile.displayName, 'Home')
  const soup = (await api('GET', '/api/recipes/soup')).json.recipe
  assert.deepEqual(soup.ingredients.map((line) => line.food), ['onion'])
  assert.deepEqual(soup.tags, ['winter'])
  assert.equal((await api('GET', '/api/recipes/newer')).status, 404)
  assert.equal((await fetch(`${base}${image}`)).status, 200)

  // The safety backup restores the state before the restore.
  const safety = fs.readFileSync(path.join(directory, 'backups', result.json.safetyBackup))
  assert.equal((await restore(safety)).status, 200)
  assert.equal((await api('GET', '/api/profile')).json.profile.displayName, 'Changed')
  assert.equal((await api('GET', '/api/recipes/newer')).status, 200)
  assert.equal((await api('GET', '/api/recipes/soup')).status, 404)
}))

test('an archive from an older Platai is migrated on restore', () => withApp(async ({ api, restore }) => {
  const archive = archiveFrom((db) => {
    runMigrations(db, MIGRATIONS.slice(0, 1))
    db.prepare("INSERT INTO settings (key, value) VALUES ('profile.displayName', '\"From v1\"')").run()
  })
  const result = await restore(archive)
  assert.equal(result.status, 200, JSON.stringify(result.json))
  assert.equal((await api('GET', '/api/profile')).json.profile.displayName, 'From v1')
  assert.equal((await api('GET', '/api/recipes')).json.total, 0)
  assert.equal((await api('POST', '/api/recipes', { name: 'After restore' })).status, 201)
}))

test('a newer, corrupted or unsafe archive is refused and changes nothing', () => withApp(async ({ api, restore, directory }) => {
  // Archives are built before the first request: building them is slow and
  // synchronous, and an idle keep-alive connection would be closed meanwhile.
  const newer = archiveFrom((db) => {
    runMigrations(db)
    db.prepare("INSERT INTO schema_migrations (version, name) VALUES (999, 'future')").run()
  })
  const brokenLinks = archiveFrom((db) => {
    runMigrations(db)
    db.exec('PRAGMA foreign_keys = OFF')
    db.exec("INSERT INTO recipes (slug, name) VALUES ('x', 'X'); INSERT INTO recipe_ingredients (recipe_id, position, food_id) VALUES (1, 0, 999)")
  }, { media: [{ path: 'recipes/new.png', data: PNG }] })
  const cases = [
    [Buffer.from('not an archive'), /valid Platai backup/],
    [gzipSync('{"format":"something-else"}'), /valid Platai backup/],
    [gzipSync(JSON.stringify({ format: 'platai-backup', version: 2, database: '', media: [] })), /format is not supported/],
    [gzipSync(JSON.stringify({ format: 'platai-backup', version: 1, database: Buffer.from('nope').toString('base64'), media: [] })), /SQLite/],
    [archiveFrom((db) => db.exec('CREATE TABLE other (id INTEGER)')), /not contain a Platai database/],
    [archiveFrom((db) => runMigrations(db), { media: [{ path: '../escape.png', data: PNG }] }), /invalid media path/],
    [archiveFrom((db) => runMigrations(db), { media: [{ path: '/abs.png', data: PNG }] }), /invalid media path/],
    [newer, /newer Platai version/],
    [brokenLinks, /invalid data relationships/]
  ]
  await seed(api)
  for (const [archive, message] of cases) {
    const result = await restore(archive)
    assert.equal(result.status, 400, message.source)
    assert.match(result.json.error, message)
    assert.equal((await api('GET', '/api/profile')).json.profile.displayName, 'Home', message.source)
    assert.equal((await api('GET', '/api/recipes/soup')).status, 200, message.source)
  }
  assert.ok(!fs.existsSync(path.join(directory, 'escape.png')))
  assert.ok(!fs.existsSync(path.join(directory, 'media', 'recipes', 'new.png')))
  assert.deepEqual(fs.readdirSync(path.join(directory, 'backups')).filter((name) => name.startsWith('.')), [])
}))

test('restore needs an archive type and an explicit confirmation', () => withApp(async ({ backup, restore, base }) => {
  const archive = await backup()
  assert.equal((await restore(archive, { 'x-platai-restore-confirm': 'yes' })).status, 400)
  assert.equal((await restore(archive, { 'content-type': 'application/json' })).status, 415)
  assert.equal((await fetch(`${base}/api/backup/restore`)).status, 405)
  assert.equal((await fetch(`${base}/api/backup`, { method: 'POST' })).status, 405)
}))

test('only the newest 5 safety backups are kept', () => withApp(async ({ backup, restore, directory }) => {
  const archive = await backup()
  for (let i = 0; i < 7; i++) assert.equal((await restore(archive)).status, 200)
  const kept = fs.readdirSync(path.join(directory, 'backups')).filter((name) => name.startsWith('platai-before-restore-'))
  assert.equal(kept.length, 5)
}))
