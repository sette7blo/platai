const COLUMNS = 'id, source_type, source_url, name, draft, warnings, image, status, created_at, updated_at, discarded_at'

export function createInboxRepository(db) {
  function getById(id) {
    return db.prepare(`SELECT ${COLUMNS} FROM inbox WHERE id = ?`).get(id) ?? null
  }

  function insert({ sourceType, sourceUrl, name, draft, warnings, image }) {
    const result = db.prepare(`
      INSERT INTO inbox (source_type, source_url, name, draft, warnings, image)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(sourceType, sourceUrl, name, JSON.stringify(draft), JSON.stringify(warnings), image)
    return getById(Number(result.lastInsertRowid))
  }

  function list(status) {
    return db.prepare(`SELECT ${COLUMNS} FROM inbox WHERE status = ? ORDER BY created_at DESC, id DESC`).all(status)
  }

  // `image` undefined keeps the image; null removes it.
  function update(id, { name, draft, status, image }) {
    if (image !== undefined) db.prepare('UPDATE inbox SET image = ? WHERE id = ?').run(image, id)
    db.prepare(`
      UPDATE inbox SET
        name = COALESCE(?, name),
        draft = COALESCE(?, draft),
        status = COALESCE(?, status),
        discarded_at = CASE
          WHEN ? = 'discarded' THEN COALESCE(discarded_at, datetime('now'))
          WHEN ? = 'pending' THEN NULL
          ELSE discarded_at END,
        updated_at = datetime('now')
      WHERE id = ?
    `).run(name ?? null, draft === undefined ? null : JSON.stringify(draft), status ?? null, status ?? null, status ?? null, id)
    return getById(id)
  }

  function remove(id) {
    return db.prepare('DELETE FROM inbox WHERE id = ?').run(id).changes > 0
  }

  // Pending items whose source URL or normalized name matches.
  function findPending({ sourceUrl, normalizedName }) {
    return db.prepare(`
      SELECT ${COLUMNS} FROM inbox
      WHERE status = 'pending' AND ((? IS NOT NULL AND source_url = ?) OR lower(trim(name)) = ?)
    `).all(sourceUrl, sourceUrl, normalizedName)
  }

  function purgeDiscarded(olderThanDays) {
    return db.prepare(`
      DELETE FROM inbox WHERE status = 'discarded' AND discarded_at < datetime('now', ?)
    `).run(`-${olderThanDays} days`).changes
  }

  function listImages() {
    return db.prepare('SELECT image FROM inbox WHERE image IS NOT NULL').all().map((row) => row.image)
  }

  return { getById, insert, list, update, remove, findPending, purgeDiscarded, listImages }
}
