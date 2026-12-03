import { el } from '../shared/dom.js'
import type { IngredientLine } from './api.js'
import { formatAmount } from './quantity-format.js'
import type { UnitSystem } from './units-table.js'

// "2 cups  flour, sifted  optional"; a line without a food is a free note.
export function ingredientItem(line: IngredientLine, system: UnitSystem): HTMLElement {
  const amount = formatAmount(line.quantity, line.quantityMax, line.unit, system)
  const counted = !line.unit && (line.quantityMax ?? line.quantity ?? 0) > 1
  const food = counted ? line.foodPlural ?? line.food : line.food
  const text = food
    ? [food, line.note ? el('span', { class: 'muted', text: `, ${line.note}` }) : null]
    : [line.note ?? line.original ?? '']
  return el('li', { class: 'ingredient' },
    el('span', { class: 'ingredient-amount', text: amount }),
    el('span', { class: 'ingredient-food' },
      ...text,
      line.optional ? el('span', { class: 'pill ingredient-optional', text: 'optional' }) : null))
}
