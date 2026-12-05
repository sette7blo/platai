import type { PageContext } from '../app/pages.js'
import { el, icon } from '../shared/dom.js'
import { ApiError } from '../shared/http.js'
import { ICONS } from '../shared/icons.js'
import { pageHeading } from '../shared/page-chrome.js'
import { loadingRegion, pageEmpty, pageError, skeleton } from '../shared/page-states.js'
import { groupByCategory } from '../shared/shopping.js'
import { formatAmount } from '../recipes/quantity-format.js'
import { addPantryText, listPantry, removePantryItems, type PantryItem } from './api.js'
import { openClearPantry } from './clear-sheet.js'
import { openPantryItemSheet } from './item-sheet.js'
import { pantryPhotoButton } from './photo-sheet.js'

export function amountText(item: Pick<PantryItem, 'quantity' | 'unit'>): string {
  return item.quantity === null ? 'Have some' : formatAmount(item.quantity, null, item.unit, 'original')
}

const itemsText = (count: number): string => `${count} item${count === 1 ? '' : 's'}`

function itemParts(item: PantryItem): Array<HTMLElement | string> {
  return [
    el('span', { class: 'pantry-item-text' },
      el('span', { class: 'pantry-item-name', text: item.food }),
      item.note ? el('span', { class: 'pantry-item-note', text: item.note }) : ''),
    item.staple ? el('span', { class: 'pill', text: 'Staple' }) : '',
    el('span', { class: `pantry-item-amount${item.quantity === null ? ' muted' : ''}`, text: amountText(item) })
  ]
}

function itemRow(item: PantryItem, onOpen: () => void): HTMLElement {
  const button = el('button', { type: 'button', class: 'pantry-item' }, ...itemParts(item))
  button.addEventListener('click', onOpen)
  return el('li', {}, button)
}

// In select mode a row is a checkbox instead of opening the item.
function selectRow(item: PantryItem, selected: Set<number>, onToggle: () => void): HTMLElement {
  const box = el('input', { type: 'checkbox', checked: selected.has(item.id), 'aria-label': `Select ${item.food}` })
  box.addEventListener('change', () => {
    if (box.checked) selected.add(item.id)
    else selected.delete(item.id)
    onToggle()
  })
  return el('li', {}, el('label', { class: 'pantry-item pantry-item--select' }, box, ...itemParts(item)))
}

function listSkeleton(): HTMLElement {
  return loadingRegion('Loading the pantry', 'pantry-groups', ...Array.from({ length: 3 }, () =>
    el('div', { class: 'pantry-group' }, skeleton({ height: 14, width: '30%', radius: 'pill' }), skeleton({ height: 48 }), skeleton({ height: 48 }))))
}

export function renderPantryPage(main: HTMLElement, context: PageContext): () => void {
  let left = false
  let items: PantryItem[] = []
  let staplesOnly = false
  let selecting = false
  const selected = new Set<number>()
  const status = el('div', { role: 'status', class: 'pantry-status' })
  const list = el('div', { class: 'pantry-groups' }, listSkeleton())

  const say = (text: string, tone: 'success' | 'error' = 'success'): void => {
    status.replaceChildren(text ? el('p', { class: `message message--${tone}`, text }) : '')
  }

  const addInput = el('input', { class: 'input', type: 'text', id: 'pantry-add', placeholder: '2 kg flour', autocomplete: 'off', enterkeyhint: 'done', maxlength: 300 })
  const addButton = el('button', { type: 'submit', class: 'button button--accent' }, icon(ICONS.plus, 18), 'Add')
  const addForm = el('form', { class: 'pantry-add' },
    el('label', { class: 'visually-hidden', for: 'pantry-add', text: 'Add to the pantry' }), addInput, addButton)
  const search = el('input', { type: 'search', placeholder: 'Search the pantry', autocomplete: 'off', enterkeyhint: 'search' })
  const staples = el('button', { type: 'button', class: 'chip', 'aria-pressed': 'false', text: 'Staples' })
  const select = el('button', { type: 'button', class: 'chip', 'aria-pressed': 'false', text: 'Select' })
  const tools = el('div', { class: 'pantry-tools' },
    el('label', { class: 'search-field', 'aria-label': 'Search the pantry' }, icon(ICONS.search, 18), search), staples, select)
  const selectedCount = el('span', { class: 'pantry-selected', 'aria-live': 'polite' })
  const selectAll = el('button', { type: 'button', class: 'button button--small', text: 'Select all' })
  const removeSelected = el('button', { type: 'button', class: 'button button--small button--danger' }, icon(ICONS.trash, 16), 'Remove')
  const selectBar = el('div', { class: 'pantry-select-bar', hidden: true }, selectedCount, selectAll, removeSelected)
  const clearAll = el('button', { type: 'button', class: 'button button--small button--quiet recipe-delete' }, icon(ICONS.trash, 16), 'Clear pantry')
  const footer = el('div', { class: 'pantry-footer', hidden: true }, clearAll)

  const shownItems = (): PantryItem[] => {
    const query = search.value.trim().toLowerCase()
    return items.filter((item) => (!staplesOnly || item.staple) && (!query || item.food.toLowerCase().includes(query)))
  }

  function drawSelectBar(): void {
    selectBar.hidden = !selecting
    selectedCount.textContent = `${selected.size} selected`
    removeSelected.disabled = !selected.size
    const shown = shownItems()
    const allShown = shown.length > 0 && shown.every((item) => selected.has(item.id))
    selectAll.textContent = allShown ? 'Select none' : 'Select all'
    selectAll.disabled = !shown.length
  }

  function setSelecting(on: boolean): void {
    selecting = on
    selected.clear()
    select.setAttribute('aria-pressed', String(on))
    draw()
  }

  function draw(): void {
    for (const id of [...selected]) if (!items.some((item) => item.id === id)) selected.delete(id)
    select.hidden = !items.length
    footer.hidden = !items.length || selecting
    drawSelectBar()
    if (!items.length) {
      list.replaceChildren(pageEmpty({
        eyebrow: 'Pantry',
        title: 'Your pantry is empty',
        description: 'Add what is in the kitchen, like "2 kg flour" or "olive oil". The grocery list leaves out what you already have.',
        compact: true
      }))
      return
    }
    const shown = shownItems()
    if (!shown.length) {
      list.replaceChildren(el('p', { class: 'muted pantry-none', text: staplesOnly && !search.value.trim() ? 'No staples yet. Open an item to mark it as one.' : 'Nothing in the pantry matches.' }))
      return
    }
    list.replaceChildren(...groupByCategory(shown).map((group) => el('section', { class: 'pantry-group', 'aria-label': group.label },
      el('h2', { class: 'pantry-group-title', text: group.label }),
      el('ul', { class: 'pantry-items' }, ...group.items.map((item) => selecting
        ? selectRow(item, selected, drawSelectBar)
        : itemRow(item, () => openPantryItemSheet(item, (message) => {
          say(message)
          void load()
        })))))))
  }

  async function load(): Promise<void> {
    try {
      const loaded = await listPantry()
      if (left) return
      items = loaded
      draw()
    } catch (problem) {
      if (!left) list.replaceChildren(pageError(problem instanceof ApiError ? problem.message : 'The pantry could not be loaded.', () => void load()))
    }
  }

  addForm.addEventListener('submit', async (event) => {
    event.preventDefault()
    const text = addInput.value.trim()
    if (!text) return
    addButton.disabled = true
    try {
      const item = await addPantryText(text)
      addInput.value = ''
      say(`${item.food}: ${amountText(item).toLowerCase()}.`)
      await load()
    } catch (problem) {
      say(problem instanceof ApiError ? problem.message : 'It could not be added.', 'error')
    } finally {
      addButton.disabled = false
      addInput.focus()
    }
  })
  search.addEventListener('input', draw)
  staples.addEventListener('click', () => {
    staplesOnly = !staplesOnly
    staples.setAttribute('aria-pressed', String(staplesOnly))
    draw()
  })

  select.addEventListener('click', () => setSelecting(!selecting))
  selectAll.addEventListener('click', () => {
    const shown = shownItems()
    if (shown.every((item) => selected.has(item.id))) for (const item of shown) selected.delete(item.id)
    else for (const item of shown) selected.add(item.id)
    draw()
  })
  removeSelected.addEventListener('click', async () => {
    const ids = [...selected]
    if (!ids.length || !window.confirm(`Remove ${itemsText(ids.length)} from the pantry?`)) return
    removeSelected.disabled = true
    try {
      const { removed } = await removePantryItems(ids)
      setSelecting(false)
      say(`Removed ${itemsText(removed)}.`)
      await load()
    } catch (problem) {
      say(problem instanceof ApiError ? problem.message : 'The items could not be removed.', 'error')
      drawSelectBar()
    }
  })
  clearAll.addEventListener('click', () => openClearPantry(items, (message) => {
    say(message)
    void load()
  }))

  const photo = context.capabilities.aiVision ? pantryPhotoButton((message) => {
    say(message)
    void load()
  }) : ''
  main.replaceChildren(pageHeading(context, { title: 'Pantry' }), addForm, photo, tools, selectBar, status, list, footer)
  void load()
  return () => { left = true }
}
