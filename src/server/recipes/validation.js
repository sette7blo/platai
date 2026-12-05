// Recipe input validation. instruction.md 5.1 and 6.1. Returns normalized
// values; ingredient lines keep food names, resolved to ids by the service.
import fs from 'node:fs'

import { httpError } from '../shared/http.js'
import { findUnit } from '../ingredients/units.js'
import { parseIngredientLine } from '../ingredients/parse.js'

export const RECIPE_CATEGORIES = JSON.parse(
  fs.readFileSync(new URL('../../shared/recipe-categories.json', import.meta.url), 'utf8')
).map((category) => category.key)

const LIMITS = {
  name: 200, description: 2000, yieldText: 100, cuisine: 60, sourceUrl: 2000, sourceName: 200,
  notes: 5000, ingredients: 100, line: 300, group: 100, unit: 30, food: 100, note: 300,
  steps: 60, step: 2000, tags: 20, tag: 30
}

const invalid = (message) => httpError(message, 400)

function optionalText(value, field, max) {
  if (value === null) return null
  if (typeof value !== 'string') throw invalid(`${field} must be text`)
  const text = value.trim()
  if (text.length > max) throw invalid(`${field} must be at most ${max} characters`)
  return text || null
}

function minutes(value, field) {
  if (value === null) return null
  if (!Number.isInteger(value) || value < 0 || value > 10000) throw invalid(`${field} must be a whole number of minutes from 0 to 10000`)
  return value
}

function boolean(value, field) {
  if (typeof value !== 'boolean') throw invalid(`${field} must be true or false`)
  return value
}

function amount(value, field) {
  if (value === null || value === undefined) return null
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1e6) {
    throw invalid(`${field} must be a number from 0 to 1000000`)
  }
  return value
}

function sourceUrl(value) {
  const text = optionalText(value, 'sourceUrl', LIMITS.sourceUrl)
  if (text === null) return null
  let url
  try {
    url = new URL(text)
  } catch {
    throw invalid('sourceUrl must be a web address')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw invalid('sourceUrl must start with http:// or https://')
  return url.href
}

function structuredLine(value, group) {
  const line = {
    group: value.group === undefined ? group : optionalText(value.group, 'ingredients group', LIMITS.group),
    quantity: amount(value.quantity, 'ingredients quantity'),
    quantityMax: amount(value.quantityMax, 'ingredients quantityMax'),
    unit: value.unit === undefined ? null : optionalText(value.unit, 'ingredients unit', LIMITS.unit),
    food: value.food === undefined ? null : optionalText(value.food, 'ingredients food', LIMITS.food),
    foodId: null,
    note: value.note === undefined ? null : optionalText(value.note, 'ingredients note', LIMITS.note),
    optional: value.optional === undefined ? false : boolean(value.optional, 'ingredients optional'),
    original: value.original === undefined ? null : optionalText(value.original, 'ingredients original', LIMITS.line)
  }
  if (value.foodId !== undefined && value.foodId !== null) {
    if (!Number.isSafeInteger(value.foodId) || value.foodId < 1) throw invalid('ingredients foodId must be a food id')
    line.foodId = value.foodId
  }
  if (line.quantityMax !== null && (line.quantity === null || line.quantityMax <= line.quantity)) {
    throw invalid('ingredients quantityMax must be greater than quantity')
  }
  if (line.unit) line.unit = findUnit(line.unit) || line.unit
  return line
}

// A heading string ("For the sauce:") is not stored as a line: it becomes the
// group of the lines after it.
function ingredients(value) {
  if (!Array.isArray(value)) throw invalid('ingredients must be a list')
  const lines = []
  let group = null
  for (const item of value) {
    if (typeof item === 'string') {
      if (item.length > LIMITS.line) throw invalid(`ingredients lines must be at most ${LIMITS.line} characters`)
      if (!item.trim()) continue
      const parsed = parseIngredientLine(item)
      if (!parsed.food && parsed.quantity === null && /:\s*$/.test(item)) {
        group = parsed.note
        continue
      }
      lines.push({ group, ...parsed, original: item.trim(), foodId: null })
    } else if (item && typeof item === 'object' && !Array.isArray(item)) {
      lines.push(structuredLine(item, group))
    } else {
      throw invalid('ingredients must contain text lines or ingredient objects')
    }
  }
  if (lines.length > LIMITS.ingredients) throw invalid(`ingredients must have at most ${LIMITS.ingredients} lines`)
  return lines
}

function steps(value) {
  if (!Array.isArray(value)) throw invalid('steps must be a list')
  const result = []
  for (const item of value) {
    const step = typeof item === 'string' ? { text: item } : item
    if (!step || typeof step !== 'object' || Array.isArray(step)) throw invalid('steps must contain text or { group, text } objects')
    const text = optionalText(step.text ?? null, 'steps text', LIMITS.step)
    if (!text) continue
    const group = step.group === undefined ? null : optionalText(step.group, 'steps group', LIMITS.group)
    result.push({ group, text })
  }
  if (result.length > LIMITS.steps) throw invalid(`steps must have at most ${LIMITS.steps} entries`)
  return result
}

function tags(value) {
  if (!Array.isArray(value)) throw invalid('tags must be a list')
  const result = new Set()
  for (const item of value) {
    if (typeof item !== 'string') throw invalid('tags must be text')
    const tag = item.replace(/\s+/g, ' ').trim().toLowerCase()
    if (tag.length > LIMITS.tag) throw invalid(`tags must be at most ${LIMITS.tag} characters each`)
    if (tag) result.add(tag)
  }
  if (result.size > LIMITS.tags) throw invalid(`tags must have at most ${LIMITS.tags} entries`)
  return [...result]
}

const FIELDS = {
  name: (value) => {
    const name = optionalText(value, 'name', LIMITS.name)
    if (!name) throw invalid('name is required')
    return name
  },
  description: (value) => optionalText(value, 'description', LIMITS.description),
  servings: (value) => {
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > 1000) {
      throw invalid('servings must be a positive number up to 1000')
    }
    return value
  },
  yieldText: (value) => optionalText(value, 'yieldText', LIMITS.yieldText),
  prepMinutes: (value) => minutes(value, 'prepMinutes'),
  cookMinutes: (value) => minutes(value, 'cookMinutes'),
  totalMinutes: (value) => minutes(value, 'totalMinutes'),
  ingredients,
  steps,
  tags,
  category: (value) => {
    if (!RECIPE_CATEGORIES.includes(value)) throw invalid(`category must be one of: ${RECIPE_CATEGORIES.join(', ')}`)
    return value
  },
  cuisine: (value) => optionalText(value, 'cuisine', LIMITS.cuisine),
  sourceUrl,
  sourceName: (value) => optionalText(value, 'sourceName', LIMITS.sourceName),
  notes: (value) => optionalText(value, 'notes', LIMITS.notes),
  favourite: (value) => boolean(value, 'favourite'),
  rating: (value) => {
    if (value === null) return null
    if (!Number.isInteger(value) || value < 1 || value > 5) throw invalid('rating must be a whole number from 1 to 5')
    return value
  },
  archived: (value) => boolean(value, 'archived'),
  // Per serving, in kcal (ADR 008).
  calories: (value) => {
    if (value === null) return null
    if (!Number.isInteger(value) || value < 1 || value > 5000) throw invalid('calories must be a whole number from 1 to 5000 (kcal per serving)')
    return value
  },
  caloriesEstimated: (value) => boolean(value, 'caloriesEstimated')
}

// Normalizes the known fields present in `input`; unknown fields are ignored.
// On create, `name` is required.
export function validateRecipe(input, { partial }) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw invalid('Recipe must be an object')
  const result = {}
  for (const [field, normalize] of Object.entries(FIELDS)) {
    if (Object.hasOwn(input, field) && input[field] !== undefined) result[field] = normalize(input[field])
  }
  if (!partial && result.name === undefined) throw invalid('name is required')
  // A number given without the flag is the user's own, not an estimate.
  if (result.calories !== undefined && (result.caloriesEstimated === undefined || result.calories === null)) result.caloriesEstimated = false
  if (result.caloriesEstimated && result.calories === undefined) throw invalid('caloriesEstimated needs calories')
  return result
}
