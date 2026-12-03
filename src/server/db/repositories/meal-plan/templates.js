import { inTransaction } from '../../transaction.js'

// Saved weeks. A template entry's `day` counts from the week's first day (0-6).
export function createPlanTemplateRepository(db) {
  function list() {
    return db.prepare(`
      SELECT t.*, COUNT(e.id) AS entry_count FROM plan_templates t
      LEFT JOIN plan_template_entries e ON e.template_id = t.id
      GROUP BY t.id ORDER BY t.name COLLATE NOCASE, t.id
    `).all()
  }

  function get(id) {
    return db.prepare('SELECT * FROM plan_templates WHERE id = ?').get(id) ?? null
  }

  function count() {
    return Number(db.prepare('SELECT COUNT(*) AS total FROM plan_templates').get().total)
  }

  function nameTaken(name, exceptId = null) {
    return Boolean(db.prepare('SELECT 1 FROM plan_templates WHERE name = ? COLLATE NOCASE AND id IS NOT ?').get(name, exceptId))
  }

  function listEntries(templateId) {
    return db.prepare('SELECT * FROM plan_template_entries WHERE template_id = ? ORDER BY day, position, id').all(templateId)
  }

  function insert(name, entries) {
    return inTransaction(db, () => {
      const id = Number(db.prepare('INSERT INTO plan_templates (name) VALUES (?)').run(name).lastInsertRowid)
      const add = db.prepare(`
        INSERT INTO plan_template_entries (template_id, day, slot, position, recipe_id, servings, note)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
      for (const entry of entries) {
        add.run(id, entry.day, entry.slot, entry.position, entry.recipeId, entry.servings, entry.note)
      }
      return id
    })
  }

  function rename(id, name) {
    db.prepare("UPDATE plan_templates SET name = ?, updated_at = datetime('now') WHERE id = ?").run(name, id)
  }

  function remove(id) {
    return db.prepare('DELETE FROM plan_templates WHERE id = ?').run(id).changes > 0
  }

  return { list, get, count, nameTaken, listEntries, insert, rename, remove }
}
