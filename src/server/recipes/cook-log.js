// Cooked meals. instruction.md section 8.3; feeds the "recently cooked" and
// "most cooked" library sorts.

import { createCookLogRepository } from '../db/repositories/cook-log.js'
import { httpError } from '../shared/http.js'

const DATE = /^\d{4}-\d{2}-\d{2}$/
const MAX_NOTE = 500
const MAX_LIMIT = 200

const invalid = (message) => httpError(message, 400)

function isDate(value) {
  return typeof value === 'string' && DATE.test(value) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value)
}

function readDate(value, field) {
  if (!isDate(value)) throw invalid(`${field} must be a date as YYYY-MM-DD`)
  return value
}

function readServings(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0.25 || value > 100) {
    throw invalid('servings must be a number from 0.25 to 100')
  }
  return Math.round(value * 100) / 100
}

function readNote(value) {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string') throw invalid('note must be text')
  const note = value.trim()
  if (note.length > MAX_NOTE) throw invalid(`note must be at most ${MAX_NOTE} characters`)
  return note || null
}

function readRating(value) {
  if (value === undefined || value === null) return null
  if (!Number.isInteger(value) || value < 1 || value > 5) throw invalid('rating must be a whole number from 1 to 5')
  return value
}

function readCount(value, field, min, max, fallback) {
  if (value === undefined || value === null || value === '') return fallback
  const number = Number(value)
  if (!Number.isInteger(number) || number < min || number > max) throw invalid(`${field} must be a whole number from ${min} to ${max}`)
  return number
}

// `requireRow(slug)` and `refsByIds(ids)` come from the recipes service;
// `today()` is the date in the profile time zone, passed in by app.js.
export function createCookLog(db, { requireRow, refsByIds, today }) {
  const repository = createCookLogRepository(db)

  function toEntries(rows) {
    const refs = refsByIds(rows.map((row) => row.recipe_id))
    return rows.map((row) => {
      const ref = refs.get(Number(row.recipe_id))
      return {
        id: Number(row.id),
        date: row.date,
        servings: row.servings,
        note: row.note,
        rating: row.rating,
        createdAt: row.created_at,
        recipe: ref ? { slug: ref.slug, name: ref.name, image: ref.image, archived: ref.archived } : null
      }
    })
  }

  // Records a cooked meal. Without a date it is today; a future date is refused.
  function logCooked(slug, input = {}) {
    const row = requireRow(slug)
    const current = today()
    const date = input.date === undefined ? current : readDate(input.date, 'date')
    if (date > current) throw invalid('date cannot be in the future')
    const id = repository.insert({
      recipeId: Number(row.id),
      date,
      servings: input.servings === undefined ? row.servings : readServings(input.servings),
      note: readNote(input.note),
      rating: readRating(input.rating)
    })
    return toEntries([repository.get(id)])[0]
  }

  // `query` holds raw query-string values.
  function listCookLog(query = {}) {
    const recipeId = query.recipe ? Number(requireRow(query.recipe).id) : undefined
    const { rows, total } = repository.list({
      recipeId,
      from: query.from ? readDate(query.from, 'from') : undefined,
      to: query.to ? readDate(query.to, 'to') : undefined,
      limit: readCount(query.limit, 'limit', 1, MAX_LIMIT, 50),
      offset: readCount(query.offset, 'offset', 0, Number.MAX_SAFE_INTEGER, 0)
    })
    return { entries: toEntries(rows), total }
  }

  function deleteCookLogEntry(id) {
    if (!Number.isInteger(id) || !repository.remove(id)) throw httpError('Cook log entry not found', 404)
  }

  return { logCooked, listCookLog, deleteCookLogEntry }
}
