import { getPantrySetting, type CookPantry } from '../shared/cook-pantry.js'
import { el } from '../shared/dom.js'
import { ApiError } from '../shared/http.js'
import { choiceGroup, openSheet } from '../shared/sheet.js'
import { logCooked, type CookLogEntry, type Recipe } from './api.js'

// The device's calendar date; the server refuses a date still ahead in the
// profile time zone, so a device in another zone gets a clear message.
export function localDate(now = new Date()): string {
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

function field(id: string, label: string, control: HTMLElement): HTMLElement {
  return el('div', { class: 'field' }, el('label', { class: 'field-label', for: id, text: label }), control)
}

// "Mark cooked" from the recipe page: date, servings, an optional note and
// rating, and taking the amounts from the pantry unless the profile says never.
// Calls `onSaved` once the entry is recorded.
export function openCookedSheet(recipe: Recipe, servings: number, onSaved: (entry: CookLogEntry, pantry: CookPantry) => void): void {
  const date = el('input', { class: 'input', type: 'date', id: 'cooked-date', value: localDate(), max: localDate(), required: true })
  const amount = el('input', { class: 'input', type: 'number', id: 'cooked-servings', inputmode: 'decimal', min: 0.25, max: 100, step: 'any', value: Number(servings.toFixed(2)) })
  const note = el('textarea', { class: 'textarea', id: 'cooked-note', rows: 2, maxlength: 500, placeholder: 'What worked, what to change' })
  let rating = ''
  const ratings = choiceGroup('Rating', [['', 'None'], ['1', '1'], ['2', '2'], ['3', '3'], ['4', '4'], ['5', '5']], rating, (value) => { rating = value })
  const status = el('div', { role: 'status' })
  const usePantry = el('input', { type: 'checkbox', id: 'cooked-pantry', checked: true })
  const pantryField = el('label', { class: 'check', hidden: true }, usePantry, el('span', {},
    el('strong', { text: 'Take from the pantry' }),
    el('span', { class: 'field-hint', text: 'Subtract the amounts used from what you have.' })))
  void getPantrySetting().then((setting) => { pantryField.hidden = setting === 'never' })

  const content = el('form', { class: 'stack', id: 'cooked-form' },
    field('cooked-date', 'Date', date),
    field('cooked-servings', 'Servings', amount),
    pantryField,
    field('cooked-note', 'Note', note),
    ratings,
    status)
  const cancel = el('button', { type: 'button', class: 'button', text: 'Cancel' })
  const save = el('button', { type: 'submit', form: 'cooked-form', class: 'button button--accent', text: 'Mark cooked' })
  const sheet = openSheet({ title: `Cooked ${recipe.name}`, content, footer: [cancel, save] })
  cancel.addEventListener('click', () => sheet.close())

  content.addEventListener('submit', async (event) => {
    event.preventDefault()
    save.disabled = true
    status.replaceChildren()
    try {
      const result = await logCooked(recipe.slug, {
        date: date.value,
        servings: Number(amount.value),
        note: note.value.trim() || undefined,
        rating: rating ? Number(rating) : undefined,
        usePantry: !pantryField.hidden && usePantry.checked
      })
      sheet.close()
      onSaved(result.entry, result.pantry)
    } catch (problem) {
      status.replaceChildren(el('p', { class: 'message message--error', text: problem instanceof ApiError ? problem.message : 'It could not be saved.' }))
      save.disabled = false
    }
  })
}
