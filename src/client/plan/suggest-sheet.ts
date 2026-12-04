import { el, icon } from '../shared/dom.js'
import { ApiError } from '../shared/http.js'
import { ICONS } from '../shared/icons.js'
import { openSheet } from '../shared/sheet.js'
import { addEntries, suggestMeals, type MealSlot, type Suggestion, type SuggestionChoice, type Suggestions } from './api.js'
import { addDays, formatDay, formatWeek } from './week.js'

const errorText = (problem: unknown): string => problem instanceof ApiError ? problem.message : 'Something went wrong.'
const meals = (count: number): string => `${count} meal${count === 1 ? '' : 's'}`

interface Row {
  suggestion: Suggestion
  choice: SuggestionChoice
}

// The suggestion's own pick and its alternatives, without recipes another
// row already shows.
function nextChoice(row: Row, rows: Row[]): SuggestionChoice {
  const options = [row.suggestion, ...row.suggestion.alternatives]
  const taken = new Set(rows.filter((other) => other !== row).map((other) => other.choice.recipe.slug))
  const start = options.findIndex((option) => option.recipe.slug === row.choice.recipe.slug)
  for (let step = 1; step <= options.length; step++) {
    const option = options[(start + step) % options.length]
    if (!taken.has(option.recipe.slug)) return option
  }
  return row.choice
}

// Proposes recipes for the week's empty meals; nothing is added until the
// user accepts what is left after swapping and removing.
export function openSuggestMeals(week: string, slots: MealSlot[], onAdded: (message: string) => void): void {
  const visible = slots.filter((slot) => !slot.hidden)
  const label = (key: string): string => slots.find((slot) => slot.key === key)?.label ?? key
  let chosenSlots: string[] | undefined
  let seed = 0
  let rows: Row[] = []

  const chips = el('div', { class: 'choice-row' })
  const list = el('div', { class: 'stack' }, el('p', { class: 'muted', text: 'Choosing recipes...' }))
  const status = el('div', { role: 'status' })
  const content = el('div', { class: 'stack' },
    el('p', { class: 'muted', text: `Recipes from your library for the empty meals of ${formatWeek(week)}, from today on. Nothing is added until you choose Add.` }),
    visible.length > 1 ? el('fieldset', { class: 'choice-group' }, el('legend', { text: 'Meals' }), chips) : '',
    list,
    status)
  const again = el('button', { type: 'button', class: 'button' }, icon(ICONS.sparkle, 16), 'Try again')
  const add = el('button', { type: 'button', class: 'button button--primary', text: 'Add', disabled: true })
  const sheet = openSheet({ title: 'Suggest meals', content, footer: [again, add] })

  function drawChips(): void {
    const current = new Set(chosenSlots ?? [])
    chips.replaceChildren(...visible.map((slot) => {
      const chip = el('button', { type: 'button', class: 'chip', 'aria-pressed': String(current.has(slot.key)), text: slot.label })
      chip.addEventListener('click', () => {
        if (current.has(slot.key) && current.size === 1) return
        if (current.has(slot.key)) current.delete(slot.key)
        else current.add(slot.key)
        chosenSlots = visible.filter((item) => current.has(item.key)).map((item) => item.key)
        void load()
      })
      return chip
    }))
  }

  function drawRows(result: Suggestions): void {
    add.disabled = !rows.length
    add.textContent = rows.length ? `Add ${meals(rows.length)}` : 'Add'
    const items = rows.map((row) => {
      const swap = el('button', { type: 'button', class: 'button button--small', text: 'Swap', disabled: !row.suggestion.alternatives.length })
      swap.addEventListener('click', () => {
        row.choice = nextChoice(row, rows)
        drawRows(result)
      })
      const remove = el('button', { type: 'button', class: 'icon-button', 'aria-label': `Remove ${row.choice.recipe.name}` }, icon(ICONS.close, 16))
      remove.addEventListener('click', () => {
        rows = rows.filter((other) => other !== row)
        drawRows(result)
      })
      return el('li', { class: 'suggest-item' },
        el('div', { class: 'suggest-text' },
          el('p', { class: 'suggest-when', text: `${formatDay(row.suggestion.date)}, ${label(row.suggestion.slot)}` }),
          el('p', { class: 'suggest-name', text: row.choice.recipe.name }),
          row.choice.reasons.length ? el('p', { class: 'suggest-why', text: row.choice.reasons.join(' · ') }) : ''),
        el('div', { class: 'suggest-actions' }, swap, remove))
    })
    const notes: HTMLElement[] = []
    if (!result.entries.length && !result.unfilled.length) {
      notes.push(el('p', { class: 'muted', text: 'Every one of these meals is already planned, or the week is over.' }))
    } else if (result.unfilled.length) {
      notes.push(el('p', { class: 'muted', text: `${meals(result.unfilled.length)} left empty: no other recipe fits. Lunch and dinner use recipes in the Main, Soup or Salad category; breakfast and snacks use their own.` }))
    }
    list.replaceChildren(items.length ? el('ul', { class: 'suggest-list' }, ...items) : '', ...notes)
  }

  async function load(): Promise<void> {
    again.disabled = true
    add.disabled = true
    status.replaceChildren()
    try {
      const result = await suggestMeals(week, addDays(week, 6), chosenSlots, seed)
      chosenSlots = result.slots
      rows = result.entries.map((suggestion) => ({ suggestion, choice: suggestion }))
      drawChips()
      drawRows(result)
    } catch (problem) {
      list.replaceChildren()
      status.replaceChildren(el('p', { class: 'message message--error', text: errorText(problem) }))
    } finally {
      again.disabled = false
    }
  }

  again.addEventListener('click', () => {
    seed += 1
    void load()
  })
  add.addEventListener('click', async () => {
    add.disabled = true
    try {
      const added = await addEntries(rows.map((row) => ({ date: row.suggestion.date, slot: row.suggestion.slot, recipe: row.choice.recipe.slug, servings: row.suggestion.servings })))
      sheet.close()
      onAdded(`Added ${meals(added.length)}.`)
    } catch (problem) {
      status.replaceChildren(el('p', { class: 'message message--error', text: errorText(problem) }))
      add.disabled = false
    }
  })
  void load()
}
