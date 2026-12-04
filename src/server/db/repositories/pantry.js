const COLUMNS = `
  pantry_items.id, pantry_items.food_id, foods.name AS food, foods.category,
  pantry_items.quantity, pantry_items.unit, pantry_items.note, pantry_items.staple,
  pantry_items.updated_at
`
const FROM = 'pantry_items JOIN foods ON foods.id = pantry_items.food_id'

export function createPantryRepository(db) {
  function getById(id) {
    return db.prepare(`SELECT ${COLUMNS} FROM ${FROM} WHERE pantry_items.id = ?`).get(id) ?? null
  }

  function getByFoodId(foodId) {
    return db.prepare(`SELECT ${COLUMNS} FROM ${FROM} WHERE pantry_items.food_id = ?`).get(foodId) ?? null
  }

  function listFoodIds() {
    return db.prepare('SELECT food_id FROM pantry_items').all().map((row) => Number(row.food_id))
  }

  // Unsorted: the service orders by shopping category.
  function list({ terms = [], staple } = {}) {
    const where = []
    const params = []
    if (terms.length) {
      where.push(`(${terms.map(() => "foods.name LIKE ? ESCAPE '\\'").join(' OR ')})`)
      params.push(...terms.map((term) => `%${term.replace(/[\\%_]/g, '\\$&')}%`))
    }
    if (staple !== undefined) {
      where.push('pantry_items.staple = ?')
      params.push(staple ? 1 : 0)
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : ''
    return db.prepare(`SELECT ${COLUMNS} FROM ${FROM} ${clause}`).all(...params)
  }

  function count() {
    return Number(db.prepare('SELECT COUNT(*) AS n FROM pantry_items').get().n)
  }

  function insert({ foodId, quantity, unit, note, staple }) {
    const result = db.prepare(`
      INSERT INTO pantry_items (food_id, quantity, unit, note, staple) VALUES (?, ?, ?, ?, ?)
    `).run(foodId, quantity, unit, note, staple ? 1 : 0)
    return getById(Number(result.lastInsertRowid))
  }

  function update(id, { quantity, unit, note, staple }) {
    db.prepare(`
      UPDATE pantry_items
      SET quantity = ?, unit = ?, note = ?, staple = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(quantity, unit, note, staple ? 1 : 0, id)
    return getById(id)
  }

  function moveToFood(id, foodId) {
    db.prepare("UPDATE pantry_items SET food_id = ?, updated_at = datetime('now') WHERE id = ?").run(foodId, id)
    return getById(id)
  }

  function remove(id) {
    return Number(db.prepare('DELETE FROM pantry_items WHERE id = ?').run(id).changes) > 0
  }

  function removeMany(ids) {
    const remove = db.prepare('DELETE FROM pantry_items WHERE id = ?')
    return ids.reduce((total, id) => total + Number(remove.run(id).changes), 0)
  }

  function clear({ keepStaples }) {
    const where = keepStaples ? 'WHERE staple = 0' : ''
    return Number(db.prepare(`DELETE FROM pantry_items ${where}`).run().changes)
  }

  return { getById, getByFoodId, listFoodIds, list, count, insert, update, moveToFood, remove, removeMany, clear }
}
