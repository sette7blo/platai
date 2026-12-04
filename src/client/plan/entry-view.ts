import { el, icon } from '../shared/dom.js'
import { askUsePantry, getPantrySetting, pantryText } from '../shared/cook-pantry.js'
import { ApiError } from '../shared/http.js'
import { ICONS } from '../shared/icons.js'
import { openSheet } from '../shared/sheet.js'
import { copyEntry, deleteEntry, markCooked, updateEntry, type MealSlot, type PlanEntry } from './api.js'
import { openPlaceSheet } from './place-sheet.js'

export interface EntryContext {
  slots: MealSlot[]
  week: string
  navigate: (path: string) => void
  // Called after any change, so the page reloads its entries.
  changed: (message?: string) => void
}

const recipeHref = (entry: PlanEntry): string => `/recipes/${encodeURIComponent(entry.recipe?.slug ?? '')}`
const servingsText = (servings: number | null): string => servings === null ? '' : `${Number(servings.toFixed(2))} serving${servings === 1 ? '' : 's'}`

function thumb(entry: PlanEntry): HTMLElement {
  if (entry.recipe?.image) return el('img', { class: 'plan-thumb', src: entry.recipe.image, alt: '', loading: 'lazy' })
  return el('span', { class: 'plan-thumb plan-thumb--empty', 'aria-hidden': 'true' }, icon(entry.recipe ? ICONS.plate : ICONS.edit, 18))
}

function entryText(entry: PlanEntry): HTMLElement {
  const title = entry.recipe ? entry.recipe.name : entry.note ?? ''
  const meta = [
    entry.recipe ? servingsText(entry.servings) : null,
    entry.recipe && entry.note ? entry.note : null,
    entry.recipe?.archived ? 'archived' : null
  ].filter(Boolean).join(' · ')
  return el('span', { class: 'plan-entry-text' },
    el('span', { class: entry.recipe ? 'plan-entry-name' : 'plan-entry-name plan-entry-note', text: title }),
    meta ? el('span', { class: 'plan-entry-meta', text: meta }) : null,
    entry.cooked ? el('span', { class: 'pill pill--accent plan-cooked' }, icon(ICONS.check, 12), 'Cooked') : null)
}

function errorText(problem: unknown): string {
  return problem instanceof ApiError ? problem.message : 'It could not be saved.'
}

// The entry menu on the Plan page. No action depends on hover or drag.
function openEntryActions(entry: PlanEntry, context: EntryContext): void {
  const status = el('div', { role: 'status' })
  const list = el('div', { class: 'plan-actions' })
  const sheet = openSheet({ title: entry.recipe?.name ?? entry.note ?? 'Entry', content: el('div', { class: 'stack' }, list, status) })
  const action = (name: keyof typeof ICONS, label: string, run: () => void | Promise<void>, danger = false): HTMLElement => {
    const button = el('button', { type: 'button', class: `button button--block${danger ? ' button--danger' : ''}` }, icon(ICONS[name], 18), label)
    button.addEventListener('click', async () => {
      try {
        await run()
      } catch (problem) {
        status.replaceChildren(el('p', { class: 'message message--error', text: errorText(problem) }))
      }
    })
    return button
  }
  const place = (title: string, verb: string, save: (place: { date: string, slot: string }) => Promise<unknown>, message: string): void => {
    sheet.close()
    openPlaceSheet({ title, action: verb, date: entry.date, slot: entry.slot, slots: context.slots, week: context.week, onPick: async (picked) => {
      await save(picked)
      context.changed(message)
    } })
  }

  list.append(
    entry.recipe ? action('recipes', 'Open recipe', () => { sheet.close(); context.navigate(recipeHref(entry)) }) : '',
    action('arrowDown', 'Move', () => place('Move to', 'Move', (picked) => updateEntry(entry.id, picked), 'Moved.')),
    action('copy', 'Copy', () => place('Copy to', 'Copy', (picked) => copyEntry(entry.id, picked), 'Copied.')),
    entry.recipe ? action('servings', 'Change servings', async () => {
      const answer = window.prompt('Servings', String(entry.servings ?? ''))
      if (answer === null) return
      await updateEntry(entry.id, { servings: Number(answer) })
      sheet.close()
      context.changed()
    }) : '',
    entry.recipe && !entry.cooked ? action('check', 'Mark cooked', async () => {
      const message = await cookEntry(entry)
      sheet.close()
      context.changed(message)
    }) : '',
    action('trash', 'Remove', async () => {
      await deleteEntry(entry.id)
      sheet.close()
      context.changed('Removed.')
    }, true))
}

// Marks an entry cooked, taking from the pantry as the profile says (asking
// when it is "ask"), and returns the line to show.
async function cookEntry(entry: PlanEntry): Promise<string> {
  const { pantry } = await markCooked(entry.id, askUsePantry(await getPantrySetting()))
  return `Marked cooked. ${pantryText(pantry)}`.trim()
}

export function planEntryCard(entry: PlanEntry, context: EntryContext): HTMLElement {
  const body = entry.recipe
    ? el('a', { class: 'plan-entry-main', href: recipeHref(entry) }, thumb(entry), entryText(entry))
    : el('div', { class: 'plan-entry-main' }, thumb(entry), entryText(entry))
  const menu = el('button', { type: 'button', class: 'icon-button plan-entry-menu', 'aria-label': `Actions for ${entry.recipe?.name ?? entry.note ?? 'entry'}` }, icon(ICONS.chevronDown, 18))
  menu.addEventListener('click', () => openEntryActions(entry, context))
  return el('li', { class: `plan-entry${entry.cooked ? ' plan-entry--cooked' : ''}` }, body, menu)
}

// Today's card: open, cook (the recipe page with cook mode on) and cooked.
export function todayEntryCard(entry: PlanEntry, context: Pick<EntryContext, 'navigate' | 'changed'>): HTMLElement {
  const card = el('li', { class: `plan-entry plan-entry--today${entry.cooked ? ' plan-entry--cooked' : ''}` },
    el('div', { class: 'plan-entry-main' }, thumb(entry), entryText(entry)))
  if (!entry.recipe) return card
  const open = el('a', { class: 'button button--small', href: recipeHref(entry), text: 'Open' })
  const cook = el('button', { type: 'button', class: 'button button--small button--primary' }, icon(ICONS.plate, 16), 'Cook')
  const servings = entry.servings ?? entry.recipe.servings
  cook.addEventListener('click', () => context.navigate(`${recipeHref(entry)}?cook=1${servings ? `&servings=${Number(servings.toFixed(2))}` : ''}`))
  const cooked = el('button', { type: 'button', class: 'button button--small' }, icon(ICONS.check, 16), 'Cooked')
  cooked.addEventListener('click', async () => {
    cooked.disabled = true
    try {
      context.changed(await cookEntry(entry))
    } catch (problem) {
      cooked.disabled = false
      context.changed(errorText(problem))
    }
  })
  // A cooked entry shows its pill instead of the button.
  card.append(el('div', { class: 'plan-entry-buttons' }, open, cook, entry.cooked ? null : cooked))
  return card
}
