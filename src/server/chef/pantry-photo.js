// A photo of a cupboard, fridge or freezer read into pantry lines for the
// user to review (instruction.md 10). Nothing is written here: the user adds
// the lines they keep with the pantry's own batch endpoint.
import { httpError } from '../shared/http.js'
import { sniffImageType } from '../recipes/media.js'

export const MAX_PHOTO_BYTES = 10 * 1024 * 1024
const MAX_FOODS = 60
// Package words the ingredient reader knows; any other unit drops the count.
const UNITS = new Set(['can', 'tin', 'jar', 'package'])
// A net weight or volume printed on a label: "500 g frozen broccoli".
const MEASURES = new Set(['g', 'kg', 'ml', 'l'])
const MAX_MEASURE = 100000

export function readPhoto(buffer) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw httpError('A photo is required', 400)
  if (buffer.length > MAX_PHOTO_BYTES) throw httpError('The photo must be 10 MB or smaller', 413)
  const mediaType = sniffImageType(buffer)
  if (!mediaType) throw httpError('The photo must be a JPEG, PNG or WebP image', 400)
  return { data: buffer, mediaType }
}

// One line per food, as the pantry's add field reads it: "3 cans chickpeas",
// "6 eggs", "500 g frozen broccoli", "olive oil". A count is kept only when
// it is a whole number of loose items or of packages; a printed weight or
// volume is kept as written.
function line(item) {
  if (!item || typeof item !== 'object' || typeof item.food !== 'string') return null
  const food = item.food.replace(/\s+/g, ' ').trim().slice(0, 100)
  if (!food) return null
  const raw = typeof item.unit === 'string' ? item.unit.trim().toLowerCase().replace(/\.$/, '') : null
  if (raw && MEASURES.has(raw)) {
    const amount = Number.isFinite(item.quantity) && item.quantity > 0 && item.quantity <= MAX_MEASURE ? Math.round(item.quantity * 100) / 100 : null
    return { food, text: amount ? `${amount} ${raw} ${food}` : food }
  }
  const counted = Number.isInteger(item.quantity) && item.quantity > 0 && item.quantity <= 100
  const unit = raw ? raw.replace(/s$/, '') : null
  if (!counted || (unit && !UNITS.has(unit))) return { food, text: food }
  return { food, text: unit ? `${item.quantity} ${unit}${item.quantity === 1 ? '' : 's'} ${food}` : `${item.quantity} ${food}` }
}

// `matchFoods` is the pantry's: each name as the catalog writes it, with its
// pantry item. The same food seen twice is listed once.
export function readPantryAnswer(answer, matchFoods) {
  const lines = (Array.isArray(answer) ? answer : []).map(line).filter(Boolean)
  const matched = matchFoods(lines.map((entry) => entry.food))
  const seen = new Set()
  const items = []
  lines.forEach((entry, index) => {
    const { food, item } = matched[index]
    const key = food.toLowerCase()
    if (!food || seen.has(key) || items.length >= MAX_FOODS) return
    seen.add(key)
    items.push({ text: entry.text, food, inPantry: item ? { id: item.id, quantity: item.quantity, unit: item.unit } : null })
  })
  return items
}
