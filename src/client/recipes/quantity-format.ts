// Display of amounts, matching the server's units.js: friendly fractions for
// US units, decimals for metric, converted to the profile unit system and
// moved to a larger unit when sensible (1000 g -> 1 kg, 4 tbsp -> 1/4 cup).
import { DISPLAY_UNITS, UNITS, type UnitSystem } from './units-table.js'

export interface Amount {
  quantity: number
  unit: string | null
}

function convert(quantity: number, from: string, to: string): number {
  return (quantity * (UNITS.get(from)?.factor ?? 1)) / (UNITS.get(to)?.factor ?? 1)
}

// The unit an amount is best shown in; `quantity` may be the upper end of a
// range so both ends use the same unit.
export function displayUnit(quantity: number, unitKey: string | null, system: UnitSystem): string | null {
  const unit = unitKey ? UNITS.get(unitKey) : undefined
  if (!unit || unit.factor === undefined || !unitKey) return unitKey
  const candidates = DISPLAY_UNITS[system]?.[unit.dimension]
  if (!candidates) return unitKey
  if (unit.system === system && !candidates.includes(unit.key)) return unitKey
  let best = candidates[0]
  for (const key of candidates) {
    if (convert(quantity, unitKey, key) >= (UNITS.get(key)?.min ?? 0)) best = key
  }
  return best
}

const DENOMINATORS = [2, 3, 4, 8]

export function formatFraction(value: number): string {
  const whole = Math.floor(value)
  const rest = value - whole
  let best = { numerator: 0, denominator: 1, error: rest }
  for (const denominator of DENOMINATORS) {
    const numerator = Math.round(rest * denominator)
    const error = Math.abs(rest - numerator / denominator)
    if (error < best.error - 1e-9) best = { numerator, denominator, error }
  }
  if (best.numerator === best.denominator) return String(whole + 1)
  if (whole === 0 && best.numerator === 0) return value === 0 ? '0' : String(Number(value.toPrecision(1)))
  if (best.numerator === 0) return String(whole)
  const fraction = `${best.numerator}/${best.denominator}`
  return whole ? `${whole} ${fraction}` : fraction
}

export function formatDecimal(value: number, unitKey: string | null): string {
  if (value >= 10) return String(Math.round(value))
  const decimals = (unitKey && (UNITS.get(unitKey)?.factor ?? 1) >= 1000) ? 2 : 1
  const rounded = Number(value.toFixed(decimals))
  return String(rounded || Number(value.toPrecision(1)))
}

export function unitLabel(unitKey: string | null, value: number | null): string {
  if (!unitKey) return ''
  const unit = UNITS.get(unitKey)
  if (!unit) return unitKey
  return value !== null && value > 1 ? unit.label[1] : unit.label[0]
}

function number(value: number, unitKey: string | null): string {
  return unitKey && UNITS.get(unitKey)?.system === 'metric' ? formatDecimal(value, unitKey) : formatFraction(value)
}

// "1 1/2 cups", "2-3 cloves", "1.5 kg", "to taste", "" (no amount).
export function formatAmount(quantity: number | null, quantityMax: number | null, unitKey: string | null, system: UnitSystem): string {
  if (quantity === null) return unitLabel(unitKey, null)
  const unit = displayUnit(quantityMax ?? quantity, unitKey, system)
  const low = unit && unitKey && unit !== unitKey ? convert(quantity, unitKey, unit) : quantity
  const high = quantityMax === null ? null : unit && unitKey && unit !== unitKey ? convert(quantityMax, unitKey, unit) : quantityMax
  const text = high === null ? number(low, unit) : `${number(low, unit)}-${number(high, unit)}`
  const label = unitLabel(unit, high ?? low)
  return label ? `${text} ${label}` : text
}
