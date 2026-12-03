import { el, icon } from '../shared/dom.js'
import { ApiError } from '../shared/http.js'
import { ICONS } from '../shared/icons.js'
import { choiceGroup, openSheet } from '../shared/sheet.js'
import { createEntry, searchRecipes, type MealSlot, type PlanEntry, type RecipeChoice } from './api.js'
import { isDate } from './week.js'

export interface AddEntryOptions {
  date: string
  slot: string
  slots: MealSlot[]
  defaultServings: number
  // Set when adding from a recipe page: the recipe is chosen, the day is not.
  recipe?: RecipeChoice
  onSaved: (entry: PlanEntry) => void
}

function recipeRow(recipe: RecipeChoice, onPick: () => void): HTMLElement {
  const button = el('button', { type: 'button', class: 'plan-pick' },
    recipe.image ? el('img', { class: 'plan-thumb', src: recipe.image, alt: '', loading: 'lazy' }) : el('span', { class: 'plan-thumb plan-thumb--empty', 'aria-hidden': 'true' }, icon(ICONS.plate, 18)),
    el('span', { class: 'plan-pick-name', text: recipe.name }))
  button.addEventListener('click', onPick)
  return el('li', {}, button)
}

// Adds a recipe (with servings) or a note to a day and slot.
export function openAddEntrySheet(options: AddEntryOptions): void {
  let chosen: RecipeChoice | null = options.recipe ?? null
  let mode: 'recipe' | 'note' = 'recipe'
  let slot = options.slot
  let searchId = 0

  const date = el('input', { class: 'input', type: 'date', id: 'entry-date', value: options.date, required: true })
  const slots = choiceGroup('Meal', options.slots.filter((item) => !item.hidden).map((item): [string, string] => [item.key, item.label]), slot, (value) => { slot = value })
  const placeFields = options.recipe ? el('div', { class: 'stack' }, el('div', { class: 'field' }, el('label', { class: 'field-label', for: 'entry-date', text: 'Day' }), date), slots) : null

  const search = el('input', { type: 'search', id: 'entry-search', placeholder: 'Search recipes', autocomplete: 'off', enterkeyhint: 'search' })
  const results = el('ul', { class: 'plan-picks', 'aria-label': 'Recipes' })
  const choice = el('div', { class: 'plan-choice' })
  const servings = el('input', { class: 'input', type: 'number', id: 'entry-servings', inputmode: 'decimal', min: 0.25, max: 100, step: 'any', value: options.defaultServings })
  const note = el('input', { class: 'input', type: 'text', id: 'entry-note', maxlength: 200, placeholder: 'Leftovers, eating out', autocomplete: 'off' })
  const status = el('div', { role: 'status' })

  const recipePart = el('div', { class: 'stack' },
    options.recipe ? null : el('label', { class: 'search-field', 'aria-label': 'Search recipes' }, icon(ICONS.search, 18), search),
    options.recipe ? null : results,
    choice,
    el('div', { class: 'field' }, el('label', { class: 'field-label', for: 'entry-servings', text: 'Servings' }), servings))
  const notePart = el('div', { class: 'field' }, el('label', { class: 'field-label', for: 'entry-note', text: 'Note' }), note)
  const modes = options.recipe ? null : choiceGroup('Add', [['recipe', 'A recipe'], ['note', 'A note instead']], mode, (value) => {
    mode = value === 'note' ? 'note' : 'recipe'
    show()
  })

  function show(): void {
    recipePart.hidden = mode !== 'recipe'
    notePart.hidden = mode !== 'note'
    choice.replaceChildren(chosen ? el('p', { class: 'plan-chosen' }, icon(ICONS.check, 16), chosen.name) : '')
  }

  async function runSearch(): Promise<void> {
    const id = ++searchId
    try {
      const recipes = await searchRecipes(search.value.trim())
      if (id !== searchId) return
      results.replaceChildren(...(recipes.length
        ? recipes.map((recipe) => recipeRow(recipe, () => { chosen = recipe; show() }))
        : [el('li', { class: 'muted', text: 'No recipes match.' })]))
    } catch {
      if (id === searchId) results.replaceChildren(el('li', { class: 'muted', text: 'Recipes could not be loaded.' }))
    }
  }
  let timer = 0
  search.addEventListener('input', () => {
    window.clearTimeout(timer)
    timer = window.setTimeout(() => void runSearch(), 200)
  })

  const content = el('form', { class: 'stack', id: 'entry-form' }, placeFields, modes, recipePart, notePart, status)
  const cancel = el('button', { type: 'button', class: 'button', text: 'Cancel' })
  const save = el('button', { type: 'submit', form: 'entry-form', class: 'button button--accent', text: 'Add to plan' })
  const sheet = openSheet({ title: options.recipe ? `Plan ${options.recipe.name}` : 'Add to plan', content, footer: [cancel, save] })
  cancel.addEventListener('click', () => sheet.close())

  content.addEventListener('submit', async (event) => {
    event.preventDefault()
    const fail = (text: string): void => { status.replaceChildren(el('p', { class: 'message message--error', text })) }
    if (!isDate(date.value)) return fail('Choose a day.')
    if (mode === 'recipe' && !chosen) return fail('Choose a recipe, or add a note instead.')
    if (mode === 'note' && !note.value.trim()) return fail('Write a note.')
    save.disabled = true
    try {
      const entry = await createEntry(mode === 'recipe' && chosen
        ? { date: date.value, slot, recipe: chosen.slug, servings: Number(servings.value) }
        : { date: date.value, slot, note: note.value.trim() })
      sheet.close()
      options.onSaved(entry)
    } catch (problem) {
      fail(problem instanceof ApiError ? problem.message : 'It could not be added.')
      save.disabled = false
    }
  })

  show()
  if (!options.recipe) void runSearch()
}
