import type { PageContext } from '../app/pages.js'
import { el, icon } from '../shared/dom.js'
import { ApiError } from '../shared/http.js'
import { ICONS } from '../shared/icons.js'
import { pageHeading } from '../shared/page-chrome.js'
import { loadingRegion, pageEmpty, pageError, skeleton } from '../shared/page-states.js'
import { groupByCategory } from '../shared/shopping.js'
import { formatAmount } from '../recipes/quantity-format.js'
import { addPantryText, listPantry, type PantryItem } from './api.js'
import { openPantryItemSheet } from './item-sheet.js'

export function amountText(item: Pick<PantryItem, 'quantity' | 'unit'>): string {
  return item.quantity === null ? 'Have some' : formatAmount(item.quantity, null, item.unit, 'original')
}

function itemRow(item: PantryItem, onOpen: () => void): HTMLElement {
  const button = el('button', { type: 'button', class: 'pantry-item' },
    el('span', { class: 'pantry-item-text' },
      el('span', { class: 'pantry-item-name', text: item.food }),
      item.note ? el('span', { class: 'pantry-item-note', text: item.note }) : null),
    item.staple ? el('span', { class: 'pill', text: 'Staple' }) : null,
    el('span', { class: `pantry-item-amount${item.quantity === null ? ' muted' : ''}`, text: amountText(item) }))
  button.addEventListener('click', onOpen)
  return el('li', {}, button)
}

function listSkeleton(): HTMLElement {
  return loadingRegion('Loading the pantry', 'pantry-groups', ...Array.from({ length: 3 }, () =>
    el('div', { class: 'pantry-group' }, skeleton({ height: 14, width: '30%', radius: 'pill' }), skeleton({ height: 48 }), skeleton({ height: 48 }))))
}

export function renderPantryPage(main: HTMLElement, context: PageContext): () => void {
  let left = false
  let items: PantryItem[] = []
  let staplesOnly = false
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
  const tools = el('div', { class: 'pantry-tools' },
    el('label', { class: 'search-field', 'aria-label': 'Search the pantry' }, icon(ICONS.search, 18), search), staples)

  function draw(): void {
    if (!items.length) {
      list.replaceChildren(pageEmpty({
        eyebrow: 'Pantry',
        title: 'Your pantry is empty',
        description: 'Add what is in the kitchen, like "2 kg flour" or "olive oil". The grocery list leaves out what you already have.',
        compact: true
      }))
      return
    }
    const query = search.value.trim().toLowerCase()
    const shown = items.filter((item) => (!staplesOnly || item.staple) && (!query || item.food.toLowerCase().includes(query)))
    if (!shown.length) {
      list.replaceChildren(el('p', { class: 'muted pantry-none', text: staplesOnly && !query ? 'No staples yet. Open an item to mark it as one.' : 'Nothing in the pantry matches.' }))
      return
    }
    list.replaceChildren(...groupByCategory(shown).map((group) => el('section', { class: 'pantry-group', 'aria-label': group.label },
      el('h2', { class: 'pantry-group-title', text: group.label }),
      el('ul', { class: 'pantry-items' }, ...group.items.map((item) => itemRow(item, () => openPantryItemSheet(item, (message) => {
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

  main.replaceChildren(pageHeading(context, { title: 'Pantry' }), addForm, tools, status, list)
  void load()
  return () => { left = true }
}
