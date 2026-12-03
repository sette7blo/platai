const COLUMNS = 'id, name, category, created_at, updated_at'

export function createFoodRepository(db) {
  function getById(id) {
    return db.prepare(`SELECT ${COLUMNS} FROM foods WHERE id = ?`).get(id) ?? null
  }

  // The name column is COLLATE NOCASE, so "Onion" finds "onion".
  function findByName(name) {
    return db.prepare(`SELECT ${COLUMNS} FROM foods WHERE name = ?`).get(name) ?? null
  }

  function insert({ name, category }) {
    const result = db.prepare('INSERT INTO foods (name, category) VALUES (?, ?)').run(name, category)
    return getById(Number(result.lastInsertRowid))
  }

  // A food matches when its name contains any of `terms`.
  function list({ terms = [], category } = {}) {
    const where = []
    const params = []
    if (terms.length) {
      where.push(`(${terms.map(() => "name LIKE ? ESCAPE '\\'").join(' OR ')})`)
      params.push(...terms.map((term) => `%${term.replace(/[\\%_]/g, '\\$&')}%`))
    }
    if (category) {
      where.push('category = ?')
      params.push(category)
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : ''
    return db.prepare(`SELECT ${COLUMNS} FROM foods ${clause} ORDER BY name COLLATE NOCASE, id`).all(...params)
  }

  function update(id, { name, category }) {
    db.prepare(`
      UPDATE foods SET name = ?, category = ?, updated_at = datetime('now') WHERE id = ?
    `).run(name, category, id)
    return getById(id)
  }

  function remove(id) {
    return Number(db.prepare('DELETE FROM foods WHERE id = ?').run(id).changes) > 0
  }

  return { getById, findByName, insert, list, update, remove }
}
