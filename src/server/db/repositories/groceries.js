import { inTransaction } from '../transaction.js'

const COLUMNS = 'id, food_id, quantity, unit, text, category, checked, manual, merge_key, sources, pantry_item_id, pantry_quantity, updated_at'

export function createGroceryRepository(db) {
  // Nests inside a transaction already open (merging foods).
  const transaction = (run) => inTransaction(db, run)

  function getById(id) {
    return db.prepare(`SELECT ${COLUMNS} FROM grocery_lines WHERE id = ?`).get(id) ?? null
  }

  // Unsorted: the service orders by shopping category.
  function list() {
    return db.prepare(`SELECT ${COLUMNS} FROM grocery_lines`).all()
  }

  function count() {
    return Number(db.prepare('SELECT COUNT(*) AS n FROM grocery_lines').get().n)
  }

  function insert({ foodId, quantity, unit, text, category, checked = false, manual, mergeKey, sources = [], pantryItemId = null, pantryQuantity = null }) {
    const result = db.prepare(`
      INSERT INTO grocery_lines (food_id, quantity, unit, text, category, checked, manual, merge_key, sources, pantry_item_id, pantry_quantity)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(foodId, quantity, unit, text, category, checked ? 1 : 0, manual ? 1 : 0, mergeKey, JSON.stringify(sources), pantryItemId, pantryQuantity)
    return getById(Number(result.lastInsertRowid))
  }

  function update(id, { foodId, quantity, unit, text, category, checked, manual, mergeKey, pantryItemId = null, pantryQuantity = null }) {
    db.prepare(`
      UPDATE grocery_lines
      SET food_id = ?, quantity = ?, unit = ?, text = ?, category = ?, checked = ?, manual = ?, merge_key = ?,
          pantry_item_id = ?, pantry_quantity = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(foodId, quantity, unit, text, category, checked ? 1 : 0, manual ? 1 : 0, mergeKey, pantryItemId, pantryQuantity, id)
    return getById(id)
  }

  // "Need it": every line the pantry item was assumed to cover is to buy.
  function releasePantryItem(itemId) {
    return Number(db.prepare(`
      UPDATE grocery_lines SET pantry_item_id = NULL, pantry_quantity = NULL, checked = 0, updated_at = datetime('now')
      WHERE pantry_item_id = ?
    `).run(itemId).changes)
  }

  function confirmPantry() {
    return Number(db.prepare(`
      UPDATE grocery_lines SET checked = 1, updated_at = datetime('now')
      WHERE pantry_item_id IS NOT NULL AND checked = 0
    `).run().changes)
  }

  function listByFood(foodId) {
    return db.prepare(`SELECT ${COLUMNS} FROM grocery_lines WHERE food_id = ? ORDER BY id`).all(foodId)
  }

  // Merging foods: the line's food, merge key, amount, sources and check.
  function relink(id, { foodId, mergeKey, quantity, unit, sources, checked }) {
    db.prepare(`
      UPDATE grocery_lines
      SET food_id = ?, merge_key = ?, quantity = ?, unit = ?, sources = ?, checked = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(foodId, mergeKey, quantity, unit, JSON.stringify(sources), checked ? 1 : 0, id)
  }

  function remove(id) {
    return Number(db.prepare('DELETE FROM grocery_lines WHERE id = ?').run(id).changes) > 0
  }

  function removeChecked() {
    return Number(db.prepare('DELETE FROM grocery_lines WHERE checked = 1').run().changes)
  }

  // The whole list and the range it was made for.
  function removeAll() {
    const removed = Number(db.prepare('DELETE FROM grocery_lines').run().changes)
    db.prepare('DELETE FROM grocery_list').run()
    return removed
  }

  function removeGenerated() {
    db.prepare('DELETE FROM grocery_lines WHERE manual = 0').run()
  }

  function getRange() {
    const row = db.prepare('SELECT range_from, range_to, generated_at FROM grocery_list WHERE id = 1').get()
    return row ? { from: row.range_from, to: row.range_to, generatedAt: row.generated_at } : null
  }

  function setRange(from, to) {
    db.prepare(`
      INSERT INTO grocery_list (id, range_from, range_to) VALUES (1, ?, ?)
      ON CONFLICT (id) DO UPDATE SET range_from = excluded.range_from, range_to = excluded.range_to,
        generated_at = datetime('now')
    `).run(from, to)
  }

  return { transaction, getById, list, listByFood, count, insert, update, releasePantryItem, confirmPantry, relink, remove, removeChecked, removeAll, removeGenerated, getRange, setRange }
}
