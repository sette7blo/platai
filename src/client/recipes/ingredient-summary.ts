import { parseAmount, type EditableLine } from './editor-model.js'
import { UNITS } from './units-table.js'

// One ingredient line as the recipe reads it, for the editor's closed rows:
// "2 tbsp all-purpose flour, sifted". Empty when nothing is filled in.
export function lineSummary(line: EditableLine): string {
  const amount = line.amount.trim()
  const parsed = parseAmount(amount)
  const largest = parsed?.quantityMax ?? parsed?.quantity ?? null
  const definition = UNITS.get(line.unit)
  const unit = line.unit === 'to-taste' ? '' : definition ? definition.label[largest !== null && largest > 1 ? 1 : 0] : line.unit
  const counted = !line.unit && largest !== null && largest > 1
  const food = counted && line.foodPlural ? line.foodPlural : line.food.trim()
  const head = [amount, unit, food].filter(Boolean).join(' ')
  const note = line.note.trim()
  const tail = line.unit === 'to-taste' ? 'to taste' : ''
  return [head, note, tail].filter(Boolean).join(', ')
}
