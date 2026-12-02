// Ordered, append-only list. Never edit a released migration: add a new one.
// Each runs once inside a transaction and is recorded in schema_migrations.
export const MIGRATIONS = [
  {
    version: 1,
    name: 'foundation',
    up(db) {
      db.exec(`
        CREATE TABLE settings (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL,
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE api_keys (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          prefix TEXT NOT NULL,
          key_hash TEXT NOT NULL UNIQUE,
          scope TEXT NOT NULL DEFAULT 'admin',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          last_used_at TEXT,
          CHECK (scope IN ('admin'))
        );
      `)
    }
  },
  {
    version: 2,
    name: 'foods',
    up(db) {
      db.exec(`
        CREATE TABLE foods (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL UNIQUE COLLATE NOCASE,
          category TEXT NOT NULL DEFAULT 'other',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE INDEX foods_category ON foods (category);
      `)
    }
  }
]

function ensureMigrationTable(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `)
}

function appliedVersions(db) {
  const rows = db.prepare('SELECT version FROM schema_migrations').all()
  return new Set(rows.map((row) => Number(row.version)))
}

function applyMigration(db, migration) {
  console.log(`Applying database migration ${migration.version}: ${migration.name}`)
  db.exec('BEGIN IMMEDIATE')
  try {
    migration.up(db)
    db.prepare('INSERT INTO schema_migrations (version, name) VALUES (?, ?)')
      .run(migration.version, migration.name)
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

export function runMigrations(db, migrations = MIGRATIONS) {
  ensureMigrationTable(db)
  const applied = appliedVersions(db)
  const known = new Set(migrations.map((migration) => migration.version))

  // A database written by a newer Platai must not be opened by an older one.
  for (const version of applied) {
    if (!known.has(version)) {
      throw new Error(`Database has migration ${version}, which this version of Platai does not know. Upgrade Platai.`)
    }
  }

  for (const migration of migrations) {
    if (!applied.has(migration.version)) applyMigration(db, migration)
  }
}
