import { el, icon } from '../shared/dom.js'
import { ApiError } from '../shared/http.js'
import { ICONS } from '../shared/icons.js'
import { openSheet } from '../shared/sheet.js'
import { shrinkPhoto } from '../imports/photo.js'
import { formatAmount } from '../recipes/quantity-format.js'
import { addPantryItems, readPantryPhoto, type PhotoItem } from './api.js'

const itemsText = (count: number): string => `${count} item${count === 1 ? '' : 's'}`
const errorText = (problem: unknown, fallback: string): string => problem instanceof ApiError ? problem.message : fallback

interface Row {
  food: string
  box: HTMLInputElement
  text: HTMLInputElement
}

// A file input behind a button-like label: the phone offers the camera or
// the photo library.
function photoPicker(id: string, label: string, accent: boolean, onPick: (file: File) => void): { input: HTMLInputElement, label: HTMLLabelElement } {
  const input = el('input', { type: 'file', accept: 'image/*', class: 'visually-hidden', id })
  const button = el('label', { class: `button${accent ? ' button--accent' : ''}`, for: id }, icon(ICONS.sparkle, 18), label)
  input.addEventListener('change', () => {
    const file = input.files?.[0]
    input.value = ''
    if (file) onPick(file)
  })
  return { input, label: button }
}

// Chef lists the food in photos of the cupboard, fridge or freezer; the user
// ticks and corrects the lines, and only those are added. Foods already in
// the pantry start unticked: adding "have some" would forget their amount.
export function openPantryPhotoSheet(first: File, onAdded: (message: string) => void): void {
  const rows: Row[] = []
  const list = el('ul', { class: 'pantry-photo-list' })
  const status = el('div', { role: 'status', class: 'pantry-photo-status' })
  const add = el('button', { type: 'button', class: 'button button--accent', disabled: true })
  const another = photoPicker('pantry-photo-more', 'Another photo', false, (file) => void read(file))
  const content = el('div', { class: 'stack' },
    el('p', { class: 'field-hint', text: 'Chef lists the food it can see. Tick what to add and correct any line, like "3 cans chickpeas". Nothing is added until you choose Add.' }),
    list, status, another.input)
  const sheet = openSheet({ title: 'Add from a photo', content, footer: [another.label, add] })

  const say = (text: string, tone: 'info' | 'error' | 'success'): void => {
    status.replaceChildren(text ? el('p', { class: `message message--${tone}`, text }) : '')
  }
  const ticked = (): Row[] => rows.filter((row) => row.box.checked && row.text.value.trim())
  const count = (): void => {
    const n = ticked().length
    add.textContent = n ? `Add ${itemsText(n)}` : 'Add'
    add.disabled = n === 0
  }

  function row(item: PhotoItem): HTMLElement {
    const box = el('input', { type: 'checkbox', checked: !item.inPantry, 'aria-label': `Add ${item.food}` })
    const text = el('input', { class: 'input', type: 'text', value: item.text, maxlength: 300, 'aria-label': `Line for ${item.food}` })
    box.addEventListener('change', count)
    text.addEventListener('input', count)
    rows.push({ food: item.food.toLowerCase(), box, text })
    const have = item.inPantry ? `Already in the pantry: ${item.inPantry.quantity === null ? 'have some' : formatAmount(item.inPantry.quantity, null, item.inPantry.unit, 'original')}` : ''
    return el('li', { class: 'pantry-photo-row' }, box,
      el('div', { class: 'pantry-photo-line' }, text, have ? el('span', { class: 'field-hint', text: have }) : ''))
  }

  async function read(file: File): Promise<void> {
    another.label.classList.add('is-busy')
    add.disabled = true
    say('Chef is reading the photo, about 10 seconds...', 'info')
    try {
      const items = await readPantryPhoto(await shrinkPhoto(file))
      const fresh = items.filter((item) => !rows.some((known) => known.food === item.food.toLowerCase()))
      list.append(...fresh.map(row))
      say(fresh.length ? '' : 'Nothing new in that photo.', 'info')
    } catch (problem) {
      say(errorText(problem, 'The photo could not be read.'), 'error')
    } finally {
      another.label.classList.remove('is-busy')
      count()
    }
  }

  add.addEventListener('click', async () => {
    const chosen = ticked()
    if (!chosen.length) return
    add.disabled = true
    try {
      const { items, created } = await addPantryItems(chosen.map((entry) => entry.text.value.trim()))
      sheet.close()
      const updated = items.length - created
      onAdded(`Added ${itemsText(created)}${updated ? `, ${updated} already there updated` : ''}.`)
    } catch (problem) {
      say(errorText(problem, 'The items could not be added.'), 'error')
      count()
    }
  })

  void read(first)
}

// The page's "Add from a photo" button and its hidden file input.
export function pantryPhotoButton(onAdded: (message: string) => void): HTMLElement {
  const picker = photoPicker('pantry-photo', 'Add from a photo', false, (file) => openPantryPhotoSheet(file, onAdded))
  picker.label.classList.add('button--small')
  return el('div', { class: 'pantry-photo' }, picker.label, picker.input)
}
