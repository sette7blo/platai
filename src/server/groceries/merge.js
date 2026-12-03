// Merging scaled recipe lines into grocery lines, and how an amount is shown.
// Pure: no database. instruction.md section 11.
import { normalizeFoodName, stripDescriptors } from '../ingredients/food-names.js'
import { convert, displayAmount, formatQuantity, getUnit } from '../ingredients/units.js'

const round = (value) => Math.round(value * 1e6) / 1e6

// How a line's amount combines with others of the same food:
// - no amount, or a unit like "pinch" that says nothing of how much: "some"
// - weight or volume: the dimension, so cups and tbsp sum
// - no unit ("3 eggs"): a count
// - a count unit ("2 cans"): only with the same unit
function amountKind(quantity, unit) {
  if (quantity === null) return 'some'
  if (unit === null) return 'count'
  const known = getUnit(unit)
  if (!known || known.dimension === 'none') return 'some'
  if (known.factor !== undefined) return known.dimension
  return `unit:${known.key}`
}

export function mergeKey(foodId, quantity, unit) {
  return `${foodId}:${amountKind(quantity, unit)}`
}

// The amount a merged group comes to, in the unit to store it in. One source
// keeps its own unit; a sum is kept in the largest unit that went into it,
// moved to a larger one in that unit's system when it reaches it (1200 g ->
// 1.2 kg, 16 tbsp -> 1 cup).
function combine(parts) {
  const first = parts[0]
  if (first.quantity === null || amountKind(first.quantity, first.unit) === 'some') return { quantity: null, unit: null }
  if (parts.length === 1) return { quantity: round(first.quantity), unit: first.unit }
  const unit = getUnit(first.unit)
  if (!unit || unit.factor === undefined) {
    return { quantity: round(parts.reduce((sum, part) => sum + part.quantity, 0)), unit: first.unit }
  }
  const largest = parts.reduce((best, part) => (getUnit(part.unit).factor > getUnit(best).factor ? part.unit : best), first.unit)
  const total = parts.reduce((sum, part) => sum + convert(part.quantity, part.unit, largest), 0)
  const shown = displayAmount(total, largest, getUnit(largest).system)
  return { quantity: round(shown.quantity), unit: shown.unit }
}

// The name to shop by from the foods as the recipes wrote them, without
// preparation words: a plural when any recipe used one ("tomatoes"), since
// a list reads naturally that way; null when no recipe kept its wording.
export function writtenName(texts) {
  const names = texts.filter(Boolean).map(stripDescriptors).filter(Boolean)
  return names.find((name) => normalizeFoodName(name).toLowerCase() !== name.toLowerCase()) ?? names[0] ?? null
}

// `parts`: [{ foodId, foodText?, quantity, unit, source }], already scaled,
// ranges at their upper end. Returns one group per merge key, in first-seen
// order: [{ key, foodId, written, quantity, unit, sources }].
export function mergeParts(parts) {
  const groups = new Map()
  for (const part of parts) {
    const key = mergeKey(part.foodId, part.quantity, part.unit)
    if (!groups.has(key)) groups.set(key, { key, foodId: part.foodId, parts: [], sources: [] })
    const group = groups.get(key)
    group.parts.push(part)
    const seen = group.sources.some((source) => source.entryId === part.source.entryId)
    if (!seen) group.sources.push(part.source)
  }
  return [...groups.values()].map(({ key, foodId, parts: grouped, sources }) => ({
    key, foodId, written: writtenName(grouped.map((part) => part.foodText)), ...combine(grouped), sources
  }))
}

// "1 1/2 cups", "680 g", "3"; empty for "some". Shown in the profile's unit
// system; `original` leaves the stored unit as it is.
export function formatAmount(quantity, unit, unitSystem) {
  if (quantity === null) return ''
  return formatQuantity(quantity, unit, unitSystem)
}

// Two amounts with the same merge key added up, in the first one's unit.
export function addAmounts(a, b) {
  if (a.quantity === null || b.quantity === null) return { quantity: null, unit: null }
  const added = a.unit === null || b.unit === a.unit ? b.quantity : convert(b.quantity, b.unit, a.unit)
  return { quantity: round(a.quantity + added), unit: a.unit }
}
