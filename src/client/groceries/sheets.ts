import { el, icon } from '../shared/dom.js'
import { ApiError } from '../shared/http.js'
import { ICONS } from '../shared/icons.js'
import { openSheet } from '../shared/sheet.js'
import { isDate } from '../plan/week.js'
import { deleteGroceryLine, generateGroceries, updateGroceryLine, type GroceryLine, type GroceryList } from './api.js'
import { lineText } from './groups.js'

const errorText = (problem: unknown, fallback: string): string => (problem instanceof ApiError ? problem.message : fallback)

// The range to build the list from; it replaces the generated lines.
export function openGenerateSheet(range: { from: string, to: string }, onDone: (list: GroceryList) => void): void {
  const from = el('input', { class: 'input', type: 'date', id: 'groceries-from', value: range.from, required: true })
  const to = el('input', { class: 'input', type: 'date', id: 'groceries-to', value: range.to, required: true })
  const status = el('div', { role: 'status' })
  const content = el('form', { class: 'stack', id: 'groceries-generate' },
    el('div', { class: 'groceries-range' },
      el('div', { class: 'field' }, el('label', { class: 'field-label', for: 'groceries-from', text: 'From' }), from),
      el('div', { class: 'field' }, el('label', { class: 'field-label', for: 'groceries-to', text: 'To' }), to)),
    el('p', { class: 'field-hint', text: 'Ingredients of the recipes planned in these days, minus what the pantry has. Lines you added and lines you checked are kept.' }),
    status)
  const cancel = el('button', { type: 'button', class: 'button', text: 'Cancel' })
  const go = el('button', { type: 'submit', form: 'groceries-generate', class: 'button button--accent', text: 'Make the list' })
  const sheet = openSheet({ title: 'Make the grocery list', content, footer: [cancel, go] })
  cancel.addEventListener('click', () => sheet.close())
  content.addEventListener('submit', async (event) => {
    event.preventDefault()
    const fail = (text: string): void => { status.replaceChildren(el('p', { class: 'message message--error', text })) }
    if (!isDate(from.value) || !isDate(to.value)) return fail('Choose both days.')
    if (to.value < from.value) return fail('The last day must not be before the first.')
    go.disabled = true
    try {
      const list = await generateGroceries(from.value, to.value)
      sheet.close()
      onDone(list)
    } catch (problem) {
      fail(errorText(problem, 'The list could not be made.'))
      go.disabled = false
    }
  })
}

// Edit a line's text (parsed again on save) or delete it.
export function openLineSheet(line: GroceryLine, onChanged: (message: string) => void): void {
  const text = el('input', { class: 'input', type: 'text', id: 'grocery-line-text', maxlength: 300, value: lineText(line), autocomplete: 'off', enterkeyhint: 'done' })
  const status = el('div', { role: 'status' })
  const content = el('form', { class: 'stack', id: 'grocery-line-form' },
    el('div', { class: 'field' }, el('label', { class: 'field-label', for: 'grocery-line-text', text: 'Line' }), text),
    line.manual ? null : el('p', { class: 'field-hint', text: 'An edited line is kept as yours when the list is made again.' }),
    status)
  const remove = el('button', { type: 'button', class: 'button button--danger' }, icon(ICONS.trash, 16), 'Delete')
  const save = el('button', { type: 'submit', form: 'grocery-line-form', class: 'button button--accent', text: 'Save' })
  const sheet = openSheet({ title: 'Grocery line', content, footer: [remove, save] })
  const fail = (problem: unknown, fallback: string): void => {
    status.replaceChildren(el('p', { class: 'message message--error', text: errorText(problem, fallback) }))
  }
  remove.addEventListener('click', async () => {
    remove.disabled = true
    try {
      await deleteGroceryLine(line.id)
      sheet.close()
      onChanged('Deleted.')
    } catch (problem) {
      fail(problem, 'It could not be deleted.')
      remove.disabled = false
    }
  })
  content.addEventListener('submit', async (event) => {
    event.preventDefault()
    const value = text.value.trim()
    if (!value) return fail(null, 'Write the line, or delete it.')
    if (value === lineText(line)) {
      sheet.close()
      return
    }
    save.disabled = true
    try {
      await updateGroceryLine(line.id, { text: value })
      sheet.close()
      onChanged('Saved.')
    } catch (problem) {
      fail(problem, 'It could not be saved.')
      save.disabled = false
    }
  })
}

// Where sharing and the clipboard are not available (plain HTTP), the text
// is shown selected, ready to copy.
export function openShareText(text: string): void {
  const area = el('textarea', { class: 'textarea groceries-share', readonly: true, rows: 12, 'aria-label': 'Grocery list as text' })
  area.value = text
  const done = el('button', { type: 'button', class: 'button button--primary', text: 'Done' })
  const sheet = openSheet({ title: 'Grocery list', content: el('div', { class: 'stack' }, el('p', { class: 'field-hint', text: 'Copy the list and paste it where you like.' }), area), footer: [done] })
  done.addEventListener('click', () => sheet.close())
  area.focus()
  area.select()
}
