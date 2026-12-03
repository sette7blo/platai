// Units, conversion and display. Pure: no database, safe for any feature to
// import. instruction.md sections 6.4 and 16.
import fs from 'node:fs'

const TABLE = JSON.parse(fs.readFileSync(new URL('../../shared/units.json', import.meta.url), 'utf8'))

const UNITS = new Map(TABLE.units.map((unit) => [unit.key, Object.freeze({ ...unit })]))

function aliasPattern(alias) {
  // "fl oz" also matches "fl. oz." and "floz"; any alias may end with a period.
  return alias.split(' ').map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\.?\\s*') + '\\.?'
}

// Longest aliases first so "fl oz" wins over "fl" and "tbsp" over "t".
const MATCHERS = TABLE.units
  .flatMap((unit) => [
    ...unit.aliases.map((alias) => ({ alias, key: unit.key, flags: 'i' })),
    ...(unit.caseSensitiveAliases || []).map((alias) => ({ alias, key: unit.key, flags: '' }))
  ])
  .sort((a, b) => b.alias.length - a.alias.length)
  .map(({ alias, key, flags }) => ({ key, regex: new RegExp(`^${aliasPattern(alias)}(?![\\p{L}\\d])`, `u${flags}`) }))

function invalid(message) {
  return Object.assign(new Error(message), { statusCode: 400 })
}

export function getUnit(key) {
  return UNITS.get(key) || null
}

export function listUnits() {
  return [...UNITS.values()]
}

// Finds the unit whose alias starts `text`, e.g. "cups flour" -> cup.
// Returns { unit, length } or null.
export function matchUnitAt(text) {
  for (const { key, regex } of MATCHERS) {
    const match = regex.exec(text)
    if (match) return { unit: UNITS.get(key), length: match[0].length }
  }
  return null
}

// A unit key from any alias ("Tablespoons", "fl. oz."), or null.
export function findUnit(text) {
  if (typeof text !== 'string') return null
  const trimmed = text.trim()
  const match = matchUnitAt(trimmed)
  return match && match.length === trimmed.length ? match.unit.key : null
}

export function canConvert(from, to) {
  const a = getUnit(from)
  const b = getUnit(to)
  if (!a || !b) return false
  if (a.key === b.key) return true
  return a.dimension === b.dimension && a.factor !== undefined && b.factor !== undefined
}

export function convert(quantity, from, to) {
  if (!canConvert(from, to)) throw invalid(`Cannot convert ${from} to ${to}`)
  if (from === to) return quantity
  return (quantity * getUnit(from).factor) / getUnit(to).factor
}

// The unit to show an amount in for a unit system: the largest display unit
// the amount reaches (1000 g -> kg, 4 tbsp -> cup). Units outside the display
// list (pint, cl) stay as entered when already in the target system.
// `original` shows amounts as written: no conversion, no larger unit.
export function displayAmount(quantity, unitKey, unitSystem) {
  const unit = getUnit(unitKey)
  if (unitSystem === 'original' || !unit || unit.factor === undefined || typeof quantity !== 'number') return { quantity, unit: unitKey }
  const system = TABLE.displayUnits[unitSystem] ? unitSystem : unit.system
  const candidates = TABLE.displayUnits[system][unit.dimension]
  if (unit.system === system && !candidates.includes(unit.key)) return { quantity, unit: unitKey }

  let best = candidates[0]
  for (const key of candidates) {
    if (convert(quantity, unitKey, key) >= (getUnit(key).min ?? 0)) best = key
  }
  return { quantity: convert(quantity, unitKey, best), unit: best }
}

const DENOMINATORS = [2, 3, 4, 8]

// 0.333 -> "1/3", 1.5 -> "1 1/2". Falls back to a short decimal for amounts
// too small to show as eighths.
export function formatFraction(value) {
  const whole = Math.floor(value)
  const rest = value - whole
  let best = { numerator: 0, denominator: 1, error: rest }
  for (const denominator of DENOMINATORS) {
    const numerator = Math.round(rest * denominator)
    const error = Math.abs(rest - numerator / denominator)
    if (error < best.error - 1e-9) best = { numerator, denominator, error }
  }
  if (best.numerator === best.denominator) return String(whole + 1)
  if (whole === 0 && best.numerator === 0) {
    return value === 0 ? '0' : String(Number(value.toPrecision(1)))
  }
  if (best.numerator === 0) return String(whole)
  const fraction = `${best.numerator}/${best.denominator}`
  return whole ? `${whole} ${fraction}` : fraction
}

export function formatDecimal(value, unitKey) {
  if (value >= 10) return String(Math.round(value))
  const decimals = (getUnit(unitKey)?.factor ?? 1) >= 1000 ? 2 : 1
  const rounded = Number(value.toFixed(decimals))
  return String(rounded || Number(value.toPrecision(1)))
}

export function unitLabel(unitKey, value) {
  const unit = getUnit(unitKey)
  if (!unit) return unitKey || ''
  return value !== undefined && value !== null && value > 1 ? unit.label[1] : unit.label[0]
}

// "1/3 cup", "1.5 kg", "2 cloves", "to taste". The amount is shown in the
// profile unit system when it has a weight or volume.
export function formatQuantity(quantity, unitKey, unitSystem) {
  if (typeof quantity !== 'number' || !Number.isFinite(quantity)) return unitLabel(unitKey)
  const shown = displayAmount(quantity, unitKey, unitSystem)
  const unit = getUnit(shown.unit)
  const number = unit?.system === 'metric'
    ? formatDecimal(shown.quantity, shown.unit)
    : formatFraction(shown.quantity)
  const label = unitLabel(shown.unit, shown.quantity)
  return label ? `${number} ${label}` : number
}
