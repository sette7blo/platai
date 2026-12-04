// Recipe library queries: search, filters, sorting and paging.

// Total time defaults to prep + cook when it was not given.
export const TOTAL_MINUTES = `COALESCE(r.total_minutes, CASE
  WHEN r.prep_minutes IS NULL AND r.cook_minutes IS NULL THEN NULL
  ELSE COALESCE(r.prep_minutes, 0) + COALESCE(r.cook_minutes, 0) END)`

// How often and when last each recipe was cooked, as extra result columns.
export const COOK_STATS = `
  (SELECT MAX(c.date) FROM cook_log c WHERE c.recipe_id = r.id) AS last_cooked,
  (SELECT COUNT(*) FROM cook_log c WHERE c.recipe_id = r.id) AS cook_count`

const SORTS = {
  name: 'r.name COLLATE NOCASE, r.id',
  newest: 'r.created_at DESC, r.id DESC',
  recent: 'last_cooked IS NULL, last_cooked DESC, r.name COLLATE NOCASE, r.id',
  most: 'cook_count DESC, last_cooked DESC, r.name COLLATE NOCASE, r.id'
}

function like(text) {
  return `%${text.replace(/[\\%_]/g, '\\$&')}%`
}

export function createRecipeSearch(db) {
  // `foodIds` are the foods matching `q`, found by the ingredients feature.
  // `pantryFoodIds`, when given, keeps recipes with at least one required
  // food line and every required food among them ("can make now").
  function list({ q, foodIds = [], pantryFoodIds, category, tag, favourite, maxMinutes, archived = false, sort = 'name', limit = 50, offset = 0 }) {
    const where = [archived ? 'r.archived_at IS NOT NULL' : 'r.archived_at IS NULL']
    const params = []

    if (q) {
      const pattern = like(q)
      const foodClause = foodIds.length
        ? `OR EXISTS (SELECT 1 FROM recipe_ingredients i WHERE i.recipe_id = r.id AND i.food_id IN (${foodIds.map(() => '?').join(', ')}))`
        : ''
      where.push(`(
        r.name LIKE ? ESCAPE '\\' OR r.cuisine LIKE ? ESCAPE '\\'
        OR EXISTS (SELECT 1 FROM recipe_tags t WHERE t.recipe_id = r.id AND t.tag LIKE ? ESCAPE '\\')
        ${foodClause}
      )`)
      params.push(pattern, pattern, pattern, ...foodIds)
    }
    if (category) {
      where.push('r.category = ?')
      params.push(category)
    }
    if (tag) {
      where.push('EXISTS (SELECT 1 FROM recipe_tags t WHERE t.recipe_id = r.id AND t.tag = ?)')
      params.push(tag)
    }
    if (favourite) where.push('r.favourite = 1')
    if (pantryFoodIds) {
      const required = 'i.recipe_id = r.id AND i.optional = 0 AND i.food_id IS NOT NULL'
      where.push(`EXISTS (SELECT 1 FROM recipe_ingredients i WHERE ${required})`)
      where.push(`NOT EXISTS (SELECT 1 FROM recipe_ingredients i WHERE ${required}
        AND i.food_id NOT IN (SELECT value FROM json_each(?)))`)
      params.push(JSON.stringify(pantryFoodIds))
    }
    if (maxMinutes !== undefined) {
      where.push(`${TOTAL_MINUTES} <= ?`)
      params.push(maxMinutes)
    }

    const clause = `WHERE ${where.join(' AND ')}`
    const total = Number(db.prepare(`SELECT COUNT(*) AS n FROM recipes r ${clause}`).get(...params).n)
    const rows = db.prepare(`
      SELECT r.*, ${COOK_STATS} FROM recipes r ${clause}
      ORDER BY ${SORTS[sort] || SORTS.name}
      LIMIT ? OFFSET ?
    `).all(...params, limit, offset)
    return { rows, total }
  }

  return { list }
}
