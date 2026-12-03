import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { runMigrations } from './migrations.js'

// A bind-mounted data folder that Docker created is owned by root, while the
// image runs as uid 1000; SQLite would only say "unable to open database file".
function requireWritableDirectory(directory) {
  try {
    fs.mkdirSync(directory, { recursive: true })
    fs.accessSync(directory, fs.constants.W_OK)
  } catch (error) {
    if (error.code !== 'EACCES' && error.code !== 'EPERM' && error.code !== 'EROFS') throw error
    const user = typeof process.getuid === 'function' ? `uid ${process.getuid()}` : 'its user'
    const fix = typeof process.getuid === 'function' ? ` For example: sudo chown -R ${process.getuid()}:${process.getgid()} <data folder>` : ''
    const message = `Platai cannot write to its data directory ${directory} (running as ${user}). Make it writable by that user.${fix}`
    throw Object.assign(new Error(message), { code: 'PLATAI_DATA_NOT_WRITABLE' })
  }
}

export function openDatabase(dbPath) {
  if (dbPath !== ':memory:') requireWritableDirectory(path.dirname(dbPath))

  const db = new DatabaseSync(dbPath)

  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
  `)

  runMigrations(db)

  return db
}
