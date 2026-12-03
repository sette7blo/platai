import { el } from '../shared/dom.js'
import { choiceGroup, openSheet } from '../shared/sheet.js'
import type { MealSlot } from './api.js'
import { formatDay, isDate, weekDays } from './week.js'

export interface PlaceOptions {
  title: string
  action: string
  date: string
  slot: string
  slots: MealSlot[]
  // The week shown on the Plan page, offered as one-tap days.
  week: string
  onPick: (place: { date: string, slot: string }) => Promise<void>
}

// Picks a day and a slot (to move or copy an entry): a day of the week shown,
// or any other date.
export function openPlaceSheet(options: PlaceOptions): void {
  let date = options.date
  let slot = options.slot
  const other = el('input', { class: 'input', type: 'date', id: 'place-date', value: date })
  const days = choiceGroup('Day', weekDays(options.week).map((day): [string, string] => [day, formatDay(day)]), date, (value) => {
    date = value
    other.value = value
  })
  other.addEventListener('change', () => { if (isDate(other.value)) date = other.value })
  const slots = choiceGroup('Meal', options.slots.filter((item) => !item.hidden || item.key === slot).map((item): [string, string] => [item.key, item.label]), slot, (value) => { slot = value })
  const status = el('div', { role: 'status' })
  const content = el('div', { class: 'stack' },
    days,
    el('div', { class: 'field' }, el('label', { class: 'field-label', for: 'place-date', text: 'Or another date' }), other),
    slots,
    status)
  const cancel = el('button', { type: 'button', class: 'button', text: 'Cancel' })
  const confirm = el('button', { type: 'button', class: 'button button--primary', text: options.action })
  const sheet = openSheet({ title: options.title, content, footer: [cancel, confirm] })
  cancel.addEventListener('click', () => sheet.close())
  confirm.addEventListener('click', async () => {
    confirm.disabled = true
    try {
      await options.onPick({ date, slot })
      sheet.close()
    } catch (problem) {
      status.replaceChildren(el('p', { class: 'message message--error', text: problem instanceof Error ? problem.message : 'It could not be saved.' }))
      confirm.disabled = false
    }
  })
}
