// Backup and restore. instruction.md 13, security.md 11. Works on a
// consistent copy of the database file and the media folder; no repository.
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { Writable } from 'node:stream'
import { gunzipSync } from 'node:zlib'

import { MIGRATIONS, runMigrations } from '../db/migrations.js'
import { httpError } from '../shared/http.js'
import { writeArchive } from './archive-stream.js'

export const ARCHIVE_FORMAT = 'platai-backup'
export const ARCHIVE_VERSION = 1
const SQLITE_HEADER = Buffer.from('SQLite format 3\0')
const MAX_UNPACKED_BYTES = 768 * 1024 * 1024
const MAX_MEDIA_FILES = 20000
// Each restore first saves the current data; only the newest few are kept.
const SAFETY_BACKUPS_KEPT = 5
const SAFETY_BACKUP_PATTERN = /^platai-before-restore-.+\.platai$/
const REQUIRED_TABLES = ['schema_migrations', 'settings', 'api_keys']
const LATEST_MIGRATION = Math.max(...MIGRATIONS.map((migration) => migration.version))

const invalid = (message) => httpError(message, 400)
const quoteLiteral = (value) => `'${String(value).replaceAll("'", "''")}'`
const quoteIdentifier = (value) => `"${String(value).replaceAll('"', '""')}"`

function tableNames(db, schema = 'main') {
  return db.prepare(`
    SELECT name FROM ${schema}.sqlite_schema
    WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
    ORDER BY name
  `).all().map((row) => row.name)
}

function assertPlataiDatabase(db) {
  const integrity = db.prepare('PRAGMA quick_check').all()
  if (integrity.length !== 1 || integrity[0].quick_check !== 'ok') throw invalid('The backup database failed SQLite integrity checks.')
  const tables = new Set(tableNames(db))
  if (REQUIRED_TABLES.some((name) => !tables.has(name))) throw invalid('The backup does not contain a Platai database.')
}

function safeMediaPath(relative) {
  if (typeof relative !== 'string' || !relative || relative.includes('\\') || relative.includes('\0')) {
    throw invalid('The backup contains an invalid media path.')
  }
  const normalized = path.posix.normalize(relative)
  if (normalized !== relative || normalized.startsWith('../') || normalized === '..' || path.posix.isAbsolute(normalized)) {
    throw invalid('The backup contains an invalid media path.')
  }
  return normalized
}

function decodeArchive(buffer) {
  let archive
  try {
    archive = JSON.parse(gunzipSync(buffer, { maxOutputLength: MAX_UNPACKED_BYTES }).toString('utf8'))
  } catch {
    throw invalid('Select a valid Platai backup archive.')
  }
  if (archive?.format !== ARCHIVE_FORMAT || typeof archive.database !== 'string' || !Array.isArray(archive.media)) {
    throw invalid('Select a valid Platai backup archive.')
  }
  if (archive.version !== ARCHIVE_VERSION) throw invalid('This backup format is not supported by this Platai version.')
  if (archive.media.length > MAX_MEDIA_FILES) throw invalid('The backup contains too many media files.')
  const database = Buffer.from(archive.database, 'base64')
  if (!database.subarray(0, SQLITE_HEADER.length).equals(SQLITE_HEADER)) throw invalid('The backup does not contain a SQLite database.')
  const media = archive.media.map((entry) => {
    if (!entry || typeof entry.data !== 'string') throw invalid('The backup contains an invalid media file.')
    return { path: safeMediaPath(entry.path), data: Buffer.from(entry.data, 'base64') }
  })
  return { database, media }
}

function columnNames(db, schema, table) {
  return db.prepare(`PRAGMA ${schema}.table_info(${quoteIdentifier(table)})`).all().map((column) => column.name)
}

// Rows are copied by column name, never by position, so a table whose columns
// are in a different order in the backup still restores correctly.
function copyTable(db, name) {
  const restored = new Set(columnNames(db, 'restore', name))
  const columns = columnNames(db, 'main', name).filter((column) => restored.has(column)).map(quoteIdentifier).join(', ')
  const table = quoteIdentifier(name)
  db.exec(`INSERT INTO main.${table} (${columns}) SELECT ${columns} FROM restore.${table}`)
}

// Replaces every row of the live database in one transaction, so a failure
// leaves the current data as it was.
function copyDatabase(db, sourcePath) {
  db.prepare('ATTACH DATABASE ? AS restore').run(sourcePath)
  db.exec('PRAGMA foreign_keys = OFF')
  try {
    const tables = tableNames(db)
    const restoredTables = new Set(tableNames(db, 'restore'))
    if (tables.some((name) => !restoredTables.has(name))) throw invalid('The backup schema is not compatible with this Platai version.')
    db.exec('BEGIN IMMEDIATE')
    try {
      for (const name of [...tables].reverse()) db.exec(`DELETE FROM main.${quoteIdentifier(name)}`)
      for (const name of tables) copyTable(db, name)
      const hasSequence = (schema) => db.prepare(`SELECT 1 FROM ${schema}.sqlite_schema WHERE type = 'table' AND name = 'sqlite_sequence'`).get()
      if (hasSequence('main') && hasSequence('restore')) {
        db.exec('DELETE FROM main.sqlite_sequence; INSERT INTO main.sqlite_sequence (name, seq) SELECT name, seq FROM restore.sqlite_sequence')
      }
      if (db.prepare('PRAGMA foreign_key_check').all().length) throw invalid('The backup contains invalid data relationships.')
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  } finally {
    db.exec('PRAGMA foreign_keys = ON')
    db.exec('DETACH DATABASE restore')
  }
}

function migrationVersion(db) {
  return Number(db.prepare('SELECT MAX(version) AS version FROM schema_migrations').get()?.version || 0)
}

function backupStamp() {
  return new Date().toISOString().replace(/[-:]/g, '').replace('.', '')
}

export function createBackupService(db, { dataDir }) {
  const backupDir = path.join(dataDir, 'backups')
  const mediaDir = path.join(dataDir, 'media')

  // VACUUM INTO takes a consistent snapshot; the archive is streamed from it.
  async function writeBackup(output) {
    fs.mkdirSync(backupDir, { recursive: true })
    const snapshot = path.join(backupDir, `.export-${randomUUID()}.db`)
    try {
      db.exec(`VACUUM INTO ${quoteLiteral(snapshot)}`)
      fs.chmodSync(snapshot, 0o600)
      const manifest = {
        format: ARCHIVE_FORMAT,
        version: ARCHIVE_VERSION,
        createdAt: new Date().toISOString(),
        migration: migrationVersion(db)
      }
      await writeArchive(output, { manifest, databaseFile: snapshot, mediaDir })
    } finally {
      fs.rmSync(snapshot, { force: true })
    }
  }

  async function createBackup() {
    const chunks = []
    await writeBackup(new Writable({ write(chunk, _encoding, done) { chunks.push(chunk); done() } }))
    return Buffer.concat(chunks)
  }

  function pruneSafetyBackups() {
    const names = fs.readdirSync(backupDir).filter((name) => SAFETY_BACKUP_PATTERN.test(name)).sort()
    for (const name of names.slice(0, -SAFETY_BACKUPS_KEPT)) fs.rmSync(path.join(backupDir, name), { force: true })
  }

  // Checks the incoming database and brings it up to this version's schema in
  // a scratch file, before anything live is touched.
  function prepareDatabase(buffer) {
    const incoming = path.join(backupDir, `.restore-${randomUUID()}.db`)
    fs.writeFileSync(incoming, buffer, { mode: 0o600 })
    try {
      const candidate = new DatabaseSync(incoming)
      try {
        assertPlataiDatabase(candidate)
        const known = new Set(MIGRATIONS.map((migration) => migration.version))
        const applied = candidate.prepare('SELECT version FROM schema_migrations').all().map((row) => Number(row.version))
        if (applied.some((version) => !known.has(version))) throw invalid('This backup was made by a newer Platai version. Upgrade Platai first.')
        candidate.exec('PRAGMA foreign_keys = ON')
        runMigrations(candidate)
        assertPlataiDatabase(candidate)
      } finally {
        candidate.close()
      }
      return incoming
    } catch (error) {
      removeDatabaseFiles(incoming)
      if (error.statusCode) throw error
      throw invalid('The backup database could not be read.')
    }
  }

  function removeDatabaseFiles(file) {
    for (const suffix of ['', '-wal', '-shm', '-journal']) fs.rmSync(`${file}${suffix}`, { force: true })
  }

  async function restoreBackup(buffer) {
    if (!Buffer.isBuffer(buffer) || !buffer.length) throw invalid('Select a valid Platai backup archive.')
    fs.mkdirSync(backupDir, { recursive: true })
    const incoming = decodeArchive(buffer)
    const prepared = prepareDatabase(incoming.database)

    let stage = null
    let previous = null
    try {
      const safetyName = `platai-before-restore-${backupStamp()}-${randomUUID().slice(0, 8)}.platai`
      const safetyPath = path.join(backupDir, safetyName)
      try {
        await writeBackup(fs.createWriteStream(safetyPath, { mode: 0o600 }))
      } catch (error) {
        fs.rmSync(safetyPath, { force: true })
        throw error
      }
      pruneSafetyBackups()

      stage = path.join(backupDir, `.media-restore-${randomUUID()}`)
      fs.mkdirSync(stage, { recursive: true })
      for (const entry of incoming.media) {
        const target = path.join(stage, ...entry.path.split('/'))
        fs.mkdirSync(path.dirname(target), { recursive: true })
        fs.writeFileSync(target, entry.data, { mode: 0o600 })
      }
      previous = path.join(backupDir, `.media-previous-${randomUUID()}`)
      if (fs.existsSync(mediaDir)) fs.renameSync(mediaDir, previous)
      fs.renameSync(stage, mediaDir)
      stage = null

      try {
        copyDatabase(db, prepared)
      } catch (error) {
        fs.rmSync(mediaDir, { recursive: true, force: true })
        if (fs.existsSync(previous)) fs.renameSync(previous, mediaDir)
        throw error
      }
      fs.rmSync(previous, { recursive: true, force: true })
      return { safetyBackup: safetyName, mediaFiles: incoming.media.length, migration: LATEST_MIGRATION }
    } finally {
      if (stage) fs.rmSync(stage, { recursive: true, force: true })
      removeDatabaseFiles(prepared)
    }
  }

  return { writeBackup, createBackup, restoreBackup }
}
