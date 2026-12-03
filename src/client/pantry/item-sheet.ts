import { el, icon } from '../shared/dom.js'
import { ApiError } from '../shared/http.js'
import { ICONS } from '../shared/icons.js'
import { openSheet } from '../shared/sheet.js'
import { UNITS } from '../recipes/units-table.js'
import { deletePantryItem, updatePantryItem, type PantryItem } from './api.js'

// Changes an item's amount, unit, note and staple flag, or removes it.
export function openPantryItemSheet(item: PantryItem, onChanged: (message: string) => void): void {
  const quantity = el('input', {
    class: 'input', type: 'number', id: 'pantry-quantity', inputmode: 'decimal', min: 0, max: 100000, step: 'any',
    value: item.quantity ?? '', placeholder: 'Have some'
  })
  const unit = el('select', { class: 'select', id: 'pantry-unit' },
    el('option', { value: '', text: 'No unit (a count)' }),
    ...[...UNITS.values()].filter((entry) => entry.key !== 'to-taste').map((entry) =>
      el('option', { value: entry.key, text: entry.label[1] ?? entry.label[0], selected: entry.key === item.unit })))
  const note = el('input', { class: 'input', type: 'text', id: 'pantry-note', maxlength: 300, value: item.note ?? '', placeholder: 'Top shelf, opened', autocomplete: 'off' })
  const staple = el('input', { type: 'checkbox', id: 'pantry-staple', checked: item.staple })
  const status = el('div', { role: 'status' })

  const content = el('form', { class: 'stack', id: 'pantry-item-form' },
    el('div', { class: 'pantry-amount' },
      el('div', { class: 'field' }, el('label', { class: 'field-label', for: 'pantry-quantity', text: 'Amount' }), quantity),
      el('div', { class: 'field' }, el('label', { class: 'field-label', for: 'pantry-unit', text: 'Unit' }), unit)),
    el('p', { class: 'field-hint', text: 'Leave the amount empty for "have some".' }),
    el('div', { class: 'field' }, el('label', { class: 'field-label', for: 'pantry-note', text: 'Note' }), note),
    el('label', { class: 'check' }, staple, el('span', {},
      el('strong', { text: 'Staple' }),
      el('span', { class: 'field-hint pantry-staple-hint', text: 'Always in stock: never added to the grocery list.' }))),
    status)
  const remove = el('button', { type: 'button', class: 'button button--danger' }, icon(ICONS.trash, 16), 'Remove')
  const save = el('button', { type: 'submit', form: 'pantry-item-form', class: 'button button--accent', text: 'Save' })
  const sheet = openSheet({ title: item.food, content, footer: [remove, save] })
  const fail = (problem: unknown, fallback: string): void => {
    status.replaceChildren(el('p', { class: 'message message--error', text: problem instanceof ApiError ? problem.message : fallback }))
  }

  remove.addEventListener('click', async () => {
    remove.disabled = true
    try {
      await deletePantryItem(item.id)
      sheet.close()
      onChanged(`Removed ${item.food}.`)
    } catch (problem) {
      fail(problem, 'It could not be removed.')
      remove.disabled = false
    }
  })

  content.addEventListener('submit', async (event) => {
    event.preventDefault()
    const amount = quantity.value.trim() === '' ? null : Number(quantity.value)
    if (amount !== null && !(amount > 0)) return fail(null, 'The amount must be above 0, or empty for "have some".')
    save.disabled = true
    try {
      await updatePantryItem(item.id, {
        quantity: amount,
        unit: amount === null ? null : unit.value || null,
        note: note.value.trim() || null,
        staple: staple.checked
      })
      sheet.close()
      onChanged(`Saved ${item.food}.`)
    } catch (problem) {
      fail(problem, 'It could not be saved.')
      save.disabled = false
    }
  })
}
