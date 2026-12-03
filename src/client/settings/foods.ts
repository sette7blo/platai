import { el, icon } from '../shared/dom.js'
import { ApiError } from '../shared/http.js'
import { ICONS } from '../shared/icons.js'
import { openSheet } from '../shared/sheet.js'
import { SHOPPING_CATEGORIES, shoppingLabel } from '../shared/shopping.js'
import { listFoods, mergeFood, updateFood, type Food } from './api.js'

const SHOWN = 60

const recipesText = (count: number): string => (count === 1 ? '1 recipe' : `${count} recipes`)
const errorText = (problem: unknown, fallback: string): string => (problem instanceof ApiError ? problem.message : fallback)

export function mergeQuestion(from: Food, into: Food): string {
  return `Merge "${from.name}" into "${into.name}"? Its recipes, pantry item and grocery lines move to "${into.name}", and "${from.name}" is deleted.`
}

// A search over the other foods; `onPick` gets the chosen one.
function foodPicker(exclude: number, onPick: (food: Food) => void): HTMLElement {
  const search = el('input', { type: 'search', placeholder: 'Find the food to keep', autocomplete: 'off', enterkeyhint: 'search' })
  const results = el('ul', { class: 'settings-food-picks', 'aria-label': 'Foods to merge into' })
  let searchId = 0
  let timer = 0
  const run = async (): Promise<void> => {
    const id = ++searchId
    const q = search.value.trim()
    if (!q) {
      results.replaceChildren()
      return
    }
    try {
      const foods = (await listFoods(q)).filter((food) => food.id !== exclude).slice(0, 12)
      if (id !== searchId) return
      results.replaceChildren(...(foods.length
        ? foods.map((food) => {
          const button = el('button', { type: 'button', class: 'settings-food-pick' },
            el('span', { text: food.name }), el('small', { class: 'muted', text: shoppingLabel(food.category) }))
          button.addEventListener('click', () => onPick(food))
          return el('li', {}, button)
        })
        : [el('li', { class: 'muted', text: 'No other food matches.' })]))
    } catch {
      if (id === searchId) results.replaceChildren(el('li', { class: 'muted', text: 'Foods could not be loaded.' }))
    }
  }
  search.addEventListener('input', () => {
    window.clearTimeout(timer)
    timer = window.setTimeout(() => void run(), 200)
  })
  return el('div', { class: 'stack' },
    el('label', { class: 'search-field', 'aria-label': 'Find the food to keep' }, icon(ICONS.search, 18), search), results)
}

// Rename, change the category, or merge into another food.
function openFoodSheet(food: Food, onChanged: (message: string) => void): void {
  const name = el('input', { class: 'input', type: 'text', id: 'food-name', maxlength: 100, value: food.name, autocomplete: 'off' })
  const category = el('select', { class: 'select', id: 'food-category' },
    ...SHOPPING_CATEGORIES.map((item) => el('option', { value: item.key, text: item.label, selected: item.key === food.category })))
  const status = el('div', { role: 'status' })
  const fail = (text: string, action?: HTMLElement): void => {
    status.replaceChildren(el('div', { class: 'message message--error' }, el('p', { text }), action ?? ''))
  }

  const merge = async (into: Food): Promise<void> => {
    if (!window.confirm(mergeQuestion(food, into))) return
    try {
      await mergeFood(food.id, into.id)
      sheet.close()
      onChanged(`Merged "${food.name}" into "${into.name}".`)
    } catch (problem) {
      fail(errorText(problem, 'The foods could not be merged.'))
    }
  }

  const form = el('form', { class: 'stack', id: 'food-form' },
    el('div', { class: 'field' }, el('label', { class: 'field-label', for: 'food-name', text: 'Name' }), name),
    el('div', { class: 'field' }, el('label', { class: 'field-label', for: 'food-category', text: 'Shopping category' }), category),
    el('p', { class: 'field-hint', text: `Used by ${recipesText(food.recipes)}.` }),
    status)
  const mergePart = el('section', { class: 'stack settings-food-merge' },
    el('h3', { text: `Merge "${food.name}" into another food` }),
    el('p', { class: 'field-hint', text: 'For two names of one thing, like scallion and green onion. Recipes keep their wording.' }),
    foodPicker(food.id, (into) => void merge(into)))
  const cancel = el('button', { type: 'button', class: 'button', text: 'Cancel' })
  const save = el('button', { type: 'submit', form: 'food-form', class: 'button button--accent', text: 'Save' })
  const sheet = openSheet({ title: food.name, content: el('div', { class: 'stack' }, form, mergePart), footer: [cancel, save] })
  cancel.addEventListener('click', () => sheet.close())

  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    const changes = { name: name.value.trim(), category: category.value }
    if (!changes.name) return fail('Give the food a name.')
    save.disabled = true
    try {
      await updateFood(food.id, changes)
      sheet.close()
      onChanged(`Saved "${changes.name}".`)
    } catch (problem) {
      save.disabled = false
      // The name is taken: offer to merge into that food instead.
      if (problem instanceof ApiError && problem.status === 409) {
        const existing = (await listFoods(changes.name).catch(() => [])).find((item) => item.name.toLowerCase() === changes.name.toLowerCase())
        if (existing && existing.id !== food.id) {
          const offer = el('button', { type: 'button', class: 'button button--small', text: `Merge into "${existing.name}"` })
          offer.addEventListener('click', () => void merge(existing))
          return fail(`"${existing.name}" already exists.`, offer)
        }
      }
      fail(errorText(problem, 'The food could not be saved.'))
    }
  })
}

// The Foods row: search the catalog, open a food to rename or merge it.
export function foodsSection(onCount: (count: number) => void): HTMLElement {
  const search = el('input', { type: 'search', placeholder: 'Search foods', autocomplete: 'off', enterkeyhint: 'search' })
  const list = el('ul', { class: 'settings-foods', 'aria-label': 'Foods' })
  const status = el('div', { role: 'status', class: 'settings-status' })
  let loadId = 0
  let timer = 0

  async function load(): Promise<void> {
    const id = ++loadId
    const q = search.value.trim()
    try {
      const foods = await listFoods(q)
      if (id !== loadId) return
      if (!q) onCount(foods.length)
      if (!foods.length) {
        list.replaceChildren(el('li', { class: 'settings-food-empty', text: q ? 'No food matches.' : 'Foods appear here as recipes and the pantry use them.' }))
        return
      }
      list.replaceChildren(...foods.slice(0, SHOWN).map((food) => {
        const button = el('button', { type: 'button', class: 'settings-food' },
          el('span', { class: 'settings-food-name', text: food.name }),
          el('span', { class: 'settings-food-meta', text: `${shoppingLabel(food.category)} · ${recipesText(food.recipes)}` }))
        button.addEventListener('click', () => openFoodSheet(food, (message) => {
          status.textContent = message
          void load()
        }))
        return el('li', {}, button)
      }), foods.length > SHOWN ? el('li', { class: 'settings-food-empty', text: `${foods.length - SHOWN} more: search to find them.` }) : '')
    } catch (problem) {
      if (id === loadId) list.replaceChildren(el('li', { class: 'settings-food-empty', text: errorText(problem, 'Foods could not be loaded.') }))
    }
  }

  search.addEventListener('input', () => {
    window.clearTimeout(timer)
    timer = window.setTimeout(() => void load(), 200)
  })
  void load()
  return el('div', { class: 'settings-fields' },
    el('label', { class: 'search-field', 'aria-label': 'Search foods' }, icon(ICONS.search, 18), search),
    status, list)
}
