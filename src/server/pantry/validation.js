// Pantry input checks. instruction.md section 10.
import { httpError } from '../shared/http.js'
import { findUnit } from '../ingredients/units.js'

export const MAX_ITEMS = 2000
export const MAX_QUANTITY = 100000
const MAX_NOTE = 300
const MAX_TEXT = 300

const invalid = (message) => httpError(message, 400)

export function readQuantity(value) {
  if (value === null) return null
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > MAX_QUANTITY) {
    throw invalid(`quantity must be a number above 0 and at most ${MAX_QUANTITY}`)
  }
  return value
}

// A unit key or any alias ("Tablespoons", "kg"); null for a count.
export function readUnit(value) {
  if (value === null || value === '') return null
  const key = findUnit(value)
  if (!key) throw invalid('unit must be a known unit')
  return key
}

export function readNote(value) {
  if (value === null) return null
  if (typeof value !== 'string') throw invalid('note must be text')
  const note = value.replace(/\s+/g, ' ').trim()
  if (note.length > MAX_NOTE) throw invalid(`note must be at most ${MAX_NOTE} characters`)
  return note || null
}

export function readStaple(value) {
  if (typeof value !== 'boolean') throw invalid('staple must be true or false')
  return value
}

export function readText(value) {
  if (typeof value !== 'string' || !value.trim()) throw invalid('text must be an ingredient line')
  if (value.length > MAX_TEXT) throw invalid(`text must be at most ${MAX_TEXT} characters`)
  return value
}

export function readFoodName(value) {
  if (typeof value !== 'string' || !value.trim()) throw invalid('food is required')
  return value
}

// "Have some" has neither; a unit needs an amount.
export function checkAmount(quantity, unit) {
  if (quantity === null && unit !== null) throw invalid('quantity is required with a unit')
}

// `?staple=true|false|1|0`; anything else is no filter.
export function readStapleFilter(value) {
  if (value === 'true' || value === '1') return true
  if (value === 'false' || value === '0') return false
  return undefined
}
