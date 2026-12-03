// The cook log: which recipe was cooked on which day. Owned by recipes.

export function createCookLogRepository(db) {
  function get(id) {
    return db.prepare('SELECT * FROM cook_log WHERE id = ?').get(id) ?? null
  }

  // A rating given with a cooked meal also becomes the recipe's rating.
  function insert({ recipeId, date, servings, note, rating }) {
    const id = Number(db.prepare(`
      INSERT INTO cook_log (recipe_id, date, servings, note, rating) VALUES (?, ?, ?, ?, ?)
    `).run(recipeId, date, servings, note, rating).lastInsertRowid)
    if (rating !== null) {
      db.prepare("UPDATE recipes SET rating = ?, updated_at = datetime('now') WHERE id = ?").run(rating, recipeId)
    }
    return id
  }

  function list({ recipeId, from, to, limit, offset }) {
    const where = []
    const params = []
    if (recipeId !== undefined) { where.push('recipe_id = ?'); params.push(recipeId) }
    if (from !== undefined) { where.push('date >= ?'); params.push(from) }
    if (to !== undefined) { where.push('date <= ?'); params.push(to) }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : ''
    const total = Number(db.prepare(`SELECT COUNT(*) AS n FROM cook_log ${clause}`).get(...params).n)
    const rows = db.prepare(`SELECT * FROM cook_log ${clause} ORDER BY date DESC, id DESC LIMIT ? OFFSET ?`)
      .all(...params, limit, offset)
    return { rows, total }
  }

  function remove(id) {
    return db.prepare('DELETE FROM cook_log WHERE id = ?').run(id).changes > 0
  }

  return { get, insert, list, remove }
}
