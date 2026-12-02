import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'

import { MIGRATIONS, runMigrations } from '../src/server/db/migrations.js'

const quiet = (run) => {
  const log = console.log
  console.log = () => {}
  try { return run() } finally { console.log = log }
}

test('migration versions are unique and ascending', () => {
  const versions = MIGRATIONS.map((migration) => migration.version)
  assert.deepEqual(versions, [...versions].sort((a, b) => a - b))
  assert.equal(new Set(versions).size, versions.length)
})

test('migrations run once and record their version', () => {
  const db = new DatabaseSync(':memory:')
  quiet(() => runMigrations(db))
  quiet(() => runMigrations(db))
  const rows = db.prepare('SELECT version FROM schema_migrations ORDER BY version').all()
  assert.deepEqual(rows.map((row) => row.version), MIGRATIONS.map((migration) => migration.version))
})

test('a failing migration rolls back and leaves no record', () => {
  const db = new DatabaseSync(':memory:')
  const broken = [{ version: 1, name: 'broken', up(conn) { conn.exec('CREATE TABLE half (id INTEGER)'); throw new Error('boom') } }]
  assert.throws(() => quiet(() => runMigrations(db, broken)), /boom/)
  assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name = 'half'").get().n, 0)
  assert.equal(db.prepare('SELECT count(*) AS n FROM schema_migrations').get().n, 0)
})

test('a database from a newer version is refused', () => {
  const db = new DatabaseSync(':memory:')
  quiet(() => runMigrations(db))
  db.prepare('INSERT INTO schema_migrations (version, name) VALUES (?, ?)').run(9999, 'future')
  assert.throws(() => runMigrations(db), /migration 9999/)
})
