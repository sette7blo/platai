// Key/value settings. Values are stored as JSON text.
export function createSettingsRepository(db) {
  function getMany(keys) {
    if (!keys.length) return {}
    const rows = db.prepare(`SELECT key, value FROM settings WHERE key IN (${keys.map(() => '?').join(', ')})`).all(...keys)
    const values = {}
    for (const row of rows) {
      try {
        values[row.key] = JSON.parse(row.value)
      } catch {
        values[row.key] = undefined
      }
    }
    return values
  }

  // Writes every entry or none.
  function setMany(entries) {
    const statement = db.prepare(`
      INSERT INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `)
    db.exec('BEGIN IMMEDIATE')
    try {
      for (const [key, value] of entries) statement.run(key, JSON.stringify(value))
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  return { getMany, setMany }
}
