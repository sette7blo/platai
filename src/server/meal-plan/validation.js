// Plan entry input checks. instruction.md section 8.1.

import { httpError } from '../shared/http.js'
import { daysBetween, isDate } from './week.js'

export const MAX_RANGE_DAYS = 62
const MAX_NOTE = 200

const invalid = (message) => httpError(message, 400)

export function readDate(value, field) {
  if (!isDate(value)) throw invalid(`${field} must be a date as YYYY-MM-DD`)
  return value
}

export function readRange(from, to) {
  readDate(from, 'from')
  readDate(to, 'to')
  const days = daysBetween(from, to)
  if (days < 0) throw invalid('to must not be before from')
  if (days + 1 > MAX_RANGE_DAYS) throw invalid(`A range is at most ${MAX_RANGE_DAYS} days`)
  return { from, to }
}

export function readSlot(value, slots) {
  if (typeof value !== 'string' || !slots.some((slot) => slot.key === value)) {
    throw invalid(`slot must be one of: ${slots.map((slot) => slot.key).join(', ')}`)
  }
  return value
}

export function readServings(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0.25 || value > 100) {
    throw invalid('servings must be a number from 0.25 to 100')
  }
  return Math.round(value * 100) / 100
}

// Empty text clears a note; null is the same.
export function readNote(value) {
  if (value === null) return null
  if (typeof value !== 'string') throw invalid('note must be text')
  const note = value.replace(/\s+/g, ' ').trim()
  if (note.length > MAX_NOTE) throw invalid(`note must be at most ${MAX_NOTE} characters`)
  return note || null
}
