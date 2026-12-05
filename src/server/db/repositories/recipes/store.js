import { inTransaction } from '../../transaction.js'
import { COOK_STATS } from './search.js'

// Recipe rows, their ingredient lines and tags. Every write that touches more
// than one table runs in one transaction.

const FIELD_COLUMNS = {
  name: 'name',
  description: 'description',
  servings: 'servings',
  yieldText: 'yield_text',
  prepMinutes: 'prep_minutes',
  cookMinutes: 'cook_minutes',
  totalMinutes: 'total_minutes',
  steps: 'steps',
  category: 'category',
  cuisine: 'cuisine',
  image: 'image',
  sourceUrl: 'source_url',
  sourceName: 'source_name',
  notes: 'notes',
  favourite: 'favourite',
  rating: 'rating',
  calories: 'calories',
  caloriesEstimated: 'calories_estimated'
}

function columnValue(field, value) {
  if (field === 'steps') return JSON.stringify(value)
  if (field === 'favourite' || field === 'caloriesEstimated') return value ? 1 : 0
  return value
}

export function createRecipeStore(db) {
  // Nests inside a transaction already open (merging foods).
  const transaction = (run) => inTransaction(db, run)

  function getBySlug(slug) {
    return db.prepare(`SELECT r.*, ${COOK_STATS} FROM recipes r WHERE r.slug = ?`).get(slug) ?? null
  }

  function listByIds(ids) {
    if (!ids.length) return []
    return db.prepare(`SELECT * FROM recipes WHERE id IN (${ids.map(() => '?').join(', ')})`).all(...ids)
  }

  function slugExists(slug) {
    return Boolean(db.prepare('SELECT 1 FROM recipes WHERE slug = ?').get(slug))
  }

  // Merging foods: lines keep their written food, so they read the same.
  function reassignFood(fromId, intoId) {
    db.prepare('UPDATE recipe_ingredients SET food_id = ? WHERE food_id = ?').run(intoId, fromId)
  }

  // Map foodId -> number of recipes with a line for it.
  function countRecipesByFood() {
    const rows = db.prepare(`
      SELECT food_id, COUNT(DISTINCT recipe_id) AS n FROM recipe_ingredients
      WHERE food_id IS NOT NULL GROUP BY food_id
    `).all()
    return new Map(rows.map((row) => [Number(row.food_id), Number(row.n)]))
  }

  function listIngredients(recipeId) {
    return db.prepare('SELECT * FROM recipe_ingredients WHERE recipe_id = ? ORDER BY position').all(recipeId)
  }

  function listTags(recipeIds) {
    if (!recipeIds.length) return []
    return db.prepare(`
      SELECT recipe_id, tag FROM recipe_tags WHERE recipe_id IN (${recipeIds.map(() => '?').join(', ')})
      ORDER BY tag
    `).all(...recipeIds)
  }

  function replaceIngredients(recipeId, lines) {
    db.prepare('DELETE FROM recipe_ingredients WHERE recipe_id = ?').run(recipeId)
    const insert = db.prepare(`
      INSERT INTO recipe_ingredients
        (recipe_id, position, group_name, quantity, quantity_max, unit, food_id, food_text, note, optional, original)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    lines.forEach((line, position) => insert.run(
      recipeId, position, line.group, line.quantity, line.quantityMax, line.unit,
      line.foodId, line.foodText ?? null, line.note, line.optional ? 1 : 0, line.original
    ))
  }

  function replaceTags(recipeId, tags) {
    db.prepare('DELETE FROM recipe_tags WHERE recipe_id = ?').run(recipeId)
    const insert = db.prepare('INSERT INTO recipe_tags (recipe_id, tag) VALUES (?, ?)')
    for (const tag of tags) insert.run(recipeId, tag)
  }

  function setFields(recipeId, fields) {
    const entries = Object.entries(fields).filter(([field]) => FIELD_COLUMNS[field])
    if (!entries.length) return
    const assignments = entries.map(([field]) => `${FIELD_COLUMNS[field]} = ?`).join(', ')
    db.prepare(`UPDATE recipes SET ${assignments} WHERE id = ?`)
      .run(...entries.map(([field, value]) => columnValue(field, value)), recipeId)
  }

  function insert({ slug, fields, ingredients = [], tags = [], archived = false }) {
    return transaction(() => {
      const result = db.prepare('INSERT INTO recipes (slug, name) VALUES (?, ?)').run(slug, fields.name)
      const id = Number(result.lastInsertRowid)
      setFields(id, fields)
      if (archived) db.prepare("UPDATE recipes SET archived_at = datetime('now') WHERE id = ?").run(id)
      replaceIngredients(id, ingredients)
      replaceTags(id, tags)
      return id
    })
  }

  // `ingredients` and `tags` replace the whole list when given.
  function update(id, { fields, ingredients, tags, archived }) {
    transaction(() => {
      setFields(id, fields)
      if (archived !== undefined) {
        db.prepare(`
          UPDATE recipes SET archived_at = CASE WHEN ? THEN COALESCE(archived_at, datetime('now')) ELSE NULL END
          WHERE id = ?
        `).run(archived ? 1 : 0, id)
      }
      if (ingredients) replaceIngredients(id, ingredients)
      if (tags) replaceTags(id, tags)
      db.prepare("UPDATE recipes SET updated_at = datetime('now') WHERE id = ?").run(id)
    })
  }

  function listSlugs({ includeArchived = false } = {}) {
    const where = includeArchived ? '' : 'WHERE archived_at IS NULL'
    return db.prepare(`SELECT slug FROM recipes ${where} ORDER BY name COLLATE NOCASE, id`).all().map((row) => row.slug)
  }

  // Recipes whose source URL or lowercased, trimmed name matches.
  function findDuplicates({ sourceUrl, normalizedName }) {
    return db.prepare(`
      SELECT slug, name FROM recipes
      WHERE (? IS NOT NULL AND source_url = ?) OR lower(trim(name)) = ?
      ORDER BY id
    `).all(sourceUrl, sourceUrl, normalizedName)
  }

  // Active recipes with their last cook date, and their required lines with
  // a food and its shopping category, in recipe order. For meal suggestions.
  function listCandidates() {
    const recipes = db.prepare(`
      SELECT r.*, ${COOK_STATS} FROM recipes r WHERE r.archived_at IS NULL ORDER BY r.id
    `).all()
    const lines = db.prepare(`
      SELECT i.recipe_id, i.food_id, f.category AS food_category
      FROM recipe_ingredients i
      JOIN foods f ON f.id = i.food_id
      JOIN recipes r ON r.id = i.recipe_id
      WHERE r.archived_at IS NULL AND i.optional = 0
      ORDER BY i.recipe_id, i.position
    `).all()
    return { recipes, lines }
  }

  function listImages() {
    return db.prepare('SELECT image FROM recipes WHERE image IS NOT NULL').all().map((row) => row.image)
  }

  function remove(id) {
    return db.prepare('DELETE FROM recipes WHERE id = ?').run(id).changes > 0
  }

  return { getBySlug, listByIds, slugExists, listIngredients, reassignFood, countRecipesByFood, listTags, listSlugs, listImages, listCandidates, findDuplicates, insert, update, remove }
}
