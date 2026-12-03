import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { openDatabase } from '../src/server/db/connection.js'

const isRoot = typeof process.getuid === 'function' && process.getuid() === 0

function quiet(run) {
  const log = console.log
  console.log = () => {}
  try {
    return run()
  } finally {
    console.log = log
  }
}

test('a missing data directory is created', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'platai-connection-'))
  try {
    const db = quiet(() => openDatabase(path.join(directory, 'nested', 'platai.db')))
    db.close()
    assert.ok(fs.existsSync(path.join(directory, 'nested', 'platai.db')))
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

// Root ignores file permissions, so the check cannot fail there.
test('a data directory that cannot be written is a clear error', { skip: isRoot || process.platform === 'win32' }, () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'platai-connection-'))
  const data = path.join(directory, 'data')
  fs.mkdirSync(data, { mode: 0o555 })
  try {
    assert.throws(() => openDatabase(path.join(data, 'platai.db')), (error) => {
      assert.equal(error.code, 'PLATAI_DATA_NOT_WRITABLE')
      assert.match(error.message, new RegExp(`cannot write to its data directory ${data.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\(running as uid \\d+\\)`))
      assert.match(error.message, /chown -R \d+:\d+/)
      return true
    })
    assert.throws(() => openDatabase(path.join(data, 'sub', 'platai.db')), { code: 'PLATAI_DATA_NOT_WRITABLE' })
  } finally {
    fs.chmodSync(data, 0o755)
    fs.rmSync(directory, { recursive: true, force: true })
  }
})
