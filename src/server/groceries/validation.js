// Grocery list input checks. instruction.md section 11.
import { httpError } from '../shared/http.js'
import { findUnit } from '../ingredients/units.js'
import { isDate } from '../meal-plan/week.js'

export const MAX_LINES = 1000
const MAX_QUANTITY = 100000
const MAX_TEXT = 300

const invalid = (message) => httpError(message, 400)

export function readDate(value, field) {
  if (!isDate(value)) throw invalid(`${field} must be a date as YYYY-MM-DD`)
  return value
}

export function readText(value) {
  if (typeof value !== 'string' || !value.trim()) throw invalid('text must be a grocery line')
  const text = value.replace(/\s+/g, ' ').trim()
  if (text.length > MAX_TEXT) throw invalid(`text must be at most ${MAX_TEXT} characters`)
  return text
}

export function readQuantity(value) {
  if (value === null) return null
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > MAX_QUANTITY) {
    throw invalid(`quantity must be a number above 0 and at most ${MAX_QUANTITY}`)
  }
  return value
}

// A unit key or any alias; null for a count.
export function readUnit(value) {
  if (value === null || value === '') return null
  const key = findUnit(value)
  if (!key) throw invalid('unit must be a known unit')
  return key
}

export function readChecked(value) {
  if (typeof value !== 'boolean') throw invalid('checked must be true or false')
  return value
}

export function checkAmount(quantity, unit) {
  if (quantity === null && unit !== null) throw invalid('quantity is required with a unit')
}
