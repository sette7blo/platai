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

test('migration 8 keeps existing food names as the original line wrote them', () => {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = ON')
  quiet(() => runMigrations(db, MIGRATIONS.filter((migration) => migration.version < 8)))
  db.exec(`
    INSERT INTO foods (id, name) VALUES (1, 'red pepper flake'), (2, 'green cabbage'), (3, 'cherry'), (4, 'rice');
    INSERT INTO recipes (id, slug, name, servings, steps) VALUES (1, 'soup', 'Soup', 4, '[]');
    INSERT INTO recipe_ingredients (recipe_id, position, unit, food_id, original) VALUES
      (1, 0, 'tsp', 1, '1 tsp Red Pepper Flakes'),
      (1, 1, 'cup', 2, '3 cups green cabbage (chopped)'),
      (1, 2, 'cup', 3, '1 cup cherries'),
      (1, 3, 'cup', 4, NULL);
  `)
  quiet(() => runMigrations(db))
  const rows = db.prepare('SELECT food_text FROM recipe_ingredients ORDER BY position').all()
  assert.deepEqual(rows.map((row) => row.food_text), ['Red Pepper Flakes', 'green cabbage', null, null])
})

test('migration 9 moves lines from foods with preparation words to the plain food', () => {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = ON')
  quiet(() => runMigrations(db, MIGRATIONS.filter((migration) => migration.version < 9)))
  db.exec(`
    INSERT INTO foods (id, name, category) VALUES (1, 'minced garlic', 'produce'), (2, 'garlic', 'produce'), (3, 'Large Eggs', 'dairy'), (4, 'ground beef', 'meat');
    INSERT INTO recipes (id, slug, name, servings, steps) VALUES (1, 'soup', 'Soup', 4, '[]');
    INSERT INTO recipe_ingredients (recipe_id, position, unit, food_id, food_text, original) VALUES
      (1, 0, 'clove', 1, 'minced garlic', '3 cloves minced garlic'),
      (1, 1, NULL, 3, NULL, NULL),
      (1, 2, 'lb', 4, 'ground beef', '1 lb ground beef');
  `)
  quiet(() => runMigrations(db))
  const lines = db.prepare('SELECT foods.name, food_text FROM recipe_ingredients JOIN foods ON foods.id = food_id ORDER BY position').all()
  assert.deepEqual(lines.map((row) => [row.name, row.food_text]), [['garlic', 'minced garlic'], ['Egg', 'Large Eggs'], ['ground beef', 'ground beef']])
  assert.deepEqual(db.prepare('SELECT name, category FROM foods ORDER BY name').all().map((row) => [row.name, row.category]), [['Egg', 'dairy'], ['garlic', 'produce'], ['ground beef', 'meat']])
})

test('migration 14 drops the cooking deduction setting and keeps the others', () => {
  const db = new DatabaseSync(':memory:')
  quiet(() => runMigrations(db, MIGRATIONS.filter((migration) => migration.version < 14)))
  db.exec(`
    INSERT INTO settings (key, value) VALUES
      ('profile.removeUsedFromPantry', '"always"'),
      ('profile.addCheckedGroceriesToPantry', 'false');
  `)
  quiet(() => runMigrations(db))
  const keys = db.prepare("SELECT key FROM settings WHERE key LIKE 'profile.%' ORDER BY key").all().map((row) => row.key)
  assert.deepEqual(keys, ['profile.addCheckedGroceriesToPantry'])
})
