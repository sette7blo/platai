import { inTransaction } from '../../transaction.js'

// Meal plan entries. Dates are 'YYYY-MM-DD' strings, so ranges compare as text.

const COLUMNS = {
  date: 'date',
  slot: 'slot',
  position: 'position',
  servings: 'servings',
  note: 'note'
}

export function createPlanEntryRepository(db) {
  const transaction = (run) => inTransaction(db, run)

  function get(id) {
    return db.prepare('SELECT * FROM plan_entries WHERE id = ?').get(id) ?? null
  }

  function listRange(from, to) {
    return db.prepare(`
      SELECT * FROM plan_entries WHERE date >= ? AND date <= ?
      ORDER BY date, position, id
    `).all(from, to)
  }

  function nextPosition(date, slot) {
    const row = db.prepare('SELECT MAX(position) AS last FROM plan_entries WHERE date = ? AND slot = ?').get(date, slot)
    return row.last === null ? 0 : Number(row.last) + 1
  }

  function insert({ date, slot, recipeId = null, servings = null, note = null }) {
    return transaction(() => {
      const result = db.prepare(`
        INSERT INTO plan_entries (date, slot, position, recipe_id, servings, note)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(date, slot, nextPosition(date, slot), recipeId, servings, note)
      return Number(result.lastInsertRowid)
    })
  }

  // A change of date or slot puts the entry last in its new place.
  function update(id, changes) {
    transaction(() => {
      const current = get(id)
      const fields = { ...changes }
      const date = fields.date ?? current.date
      const slot = fields.slot ?? current.slot
      if (date !== current.date || slot !== current.slot) fields.position = nextPosition(date, slot)
      const entries = Object.entries(fields).filter(([field]) => COLUMNS[field])
      if (!entries.length) return
      const assignments = entries.map(([field]) => `${COLUMNS[field]} = ?`).join(', ')
      db.prepare(`UPDATE plan_entries SET ${assignments}, updated_at = datetime('now') WHERE id = ?`)
        .run(...entries.map(([, value]) => value), id)
    })
  }

  function setCookLog(id, cookLogId) {
    db.prepare("UPDATE plan_entries SET cook_log_id = ?, updated_at = datetime('now') WHERE id = ?").run(cookLogId, id)
  }

  function remove(id) {
    return db.prepare('DELETE FROM plan_entries WHERE id = ?').run(id).changes > 0
  }

  function removeRange(from, to) {
    return Number(db.prepare('DELETE FROM plan_entries WHERE date >= ? AND date <= ?').run(from, to).changes)
  }

  function firstDateWithEntries(after, until) {
    const row = db.prepare('SELECT MIN(date) AS date FROM plan_entries WHERE date > ? AND date <= ?').get(after, until)
    return row.date ?? null
  }

  return { get, listRange, setCookLog, insert, update, remove, removeRange, firstDateWithEntries }
}
