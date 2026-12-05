// Chef's meal plan (instruction.md 14.1): the request, what Chef is told and
// how its answer becomes plan rows. Nothing is written here: the user adds
// the plan with the meal plan's own batch endpoint.
import { httpError } from '../shared/http.js'
import { slotCategories } from '../meal-plan/suggest.js'
import { addDays, daysBetween, isDate } from '../meal-plan/week.js'
import { readFlag, readText } from './validation.js'

const MAX_DAYS = 14
const AHEAD_DAYS = 30
const RECENT_DAYS = 14
const MAX_KEEP = 60

function readCell(value, name, slots) {
  if (!value || typeof value !== 'object' || !isDate(value.date) || !slots.some((slot) => slot.key === value.slot)) {
    throw httpError(`${name} needs a date as YYYY-MM-DD and a meal slot`, 400)
  }
  return { date: value.date, slot: value.slot }
}

// `slots` are the profile's meal slots; `today` the household's date.
export function readPlanRequest(body, { slots, today }) {
  if (!Array.isArray(body.days) || !body.days.length || body.days.length > MAX_DAYS) {
    throw httpError(`days must be a list of 1 to ${MAX_DAYS} dates`, 400)
  }
  for (const day of body.days) {
    if (!isDate(day)) throw httpError('days must be dates as YYYY-MM-DD', 400)
    const ahead = daysBetween(today, day)
    if (ahead < 0 || ahead > AHEAD_DAYS) throw httpError(`days must be from today to ${AHEAD_DAYS} days ahead`, 400)
  }
  const days = [...new Set(body.days)].sort()
  if (!Array.isArray(body.slots) || !body.slots.length) throw httpError('slots must name at least one meal', 400)
  const keys = slots.map((slot) => slot.key)
  for (const key of body.slots) {
    if (!keys.includes(key)) throw httpError(`slots must be among: ${keys.join(', ')}`, 400)
  }
  const chosen = keys.filter((key) => body.slots.includes(key))
  const request = {
    days,
    slots: chosen,
    usePantry: readFlag(body.usePantry, 'usePantry', true),
    quickWeeknights: readFlag(body.quickWeeknights, 'quickWeeknights', true),
    tryNew: readFlag(body.tryNew, 'tryNew', false),
    notes: readText(body.notes, 'notes', 300),
    swap: null,
    keep: []
  }
  // Swap: one new meal for a cell, different from the rest of the plan.
  if (body.swap !== undefined && body.swap !== null) {
    request.swap = readCell(body.swap, 'swap', slots)
    if (!Array.isArray(body.keep) || body.keep.length > MAX_KEEP) throw httpError(`keep must be a list of at most ${MAX_KEEP} meals`, 400)
    request.keep = body.keep.map((meal) => ({ ...readCell(meal, 'keep', slots), name: readText(meal.name, 'keep name', 200, { required: true }) }))
  }
  return request
}

function weekday(date) {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })
}

const slotLabel = (slots, key) => slots.find((slot) => slot.key === key)?.label ?? key

// The meals to plan: chosen days and slots that hold nothing yet, or the one
// cell to swap.
export function planCells(request, taken) {
  if (request.swap) return [request.swap]
  const cells = []
  for (const date of request.days) {
    for (const slot of request.slots) if (!taken.has(`${date}|${slot}`)) cells.push({ date, slot })
  }
  return cells
}

// What Chef is told: the pantry, the library with when each recipe was last
// cooked, the plan around the days, and the request.
export function planContext({ request, cells, slots, pantry, recipes, entries, servings }) {
  const amount = (item) => item.quantity === null ? (item.staple ? 'staple' : 'some') : `${item.quantity}${item.unit ? ` ${item.unit}` : ''}`
  const library = recipes.map((recipe) => {
    const details = [recipe.category, recipe.totalMinutes ? `${recipe.totalMinutes} min` : null, recipe.favourite ? 'favourite' : null,
      recipe.lastCooked ? `last cooked ${recipe.lastCooked}` : 'never cooked'].filter(Boolean)
    return `- ${recipe.name} (${details.join(', ')})`
  })
  const planned = entries.map((entry) => `${entry.date} ${slotLabel(slots, entry.slot)}: ${entry.recipe?.name ?? entry.note ?? ''}${entry.cooked ? ' (cooked)' : ''}`)
  const kitchen = [
    request.usePantry
      ? `Pantry (${pantry.length} items): ${pantry.length ? pantry.map((item) => `${item.food} (${amount(item)})`).join(', ') : 'empty'}.`
      : 'Pantry: the user asked not to plan around it.',
    `Recipe library (${recipes.length} recipes):`,
    ...library,
    `Meal plan and meals cooked around these days: ${planned.length ? planned.join('; ') : 'nothing'}.`
  ].join('\n')
  const lines = [
    `Household: ${servings} servings a meal.`,
    'Meals to plan:',
    ...cells.map((cell) => `- ${cell.date} (${weekday(cell.date)}) ${cell.slot}: a ${slotLabel(slots, cell.slot).toLowerCase()}`),
    `Quick on weeknights: ${request.quickWeeknights ? 'yes, at most 45 minutes in total Monday to Thursday (use the minutes listed in the library); longer dishes fit Friday to Sunday' : 'no'}.`,
    `New recipes: ${request.tryNew ? 'exactly 1 meal must be a new dish that is NOT in the recipe library, with "library": false; every other meal comes from the library' : 'none; use only library recipes'}.`,
    `Wishes: ${request.notes || 'none'}.`
  ]
  if (request.swap) {
    const current = request.keep.find((meal) => meal.date === request.swap.date && meal.slot === request.swap.slot)
    const others = request.keep.filter((meal) => meal !== current)
    if (current) lines.push(`Replace ${current.name} with something else.`)
    if (others.length) lines.push(`The rest of the plan: ${others.map((meal) => `${meal.date} ${meal.slot}: ${meal.name}`).join('; ')}.`)
    lines.push('New recipes: allowed only if no library recipe fits.')
  }
  return { kitchen, request: lines.join('\n') }
}

// Chef's answer as plan rows: a library recipe (matched by name), a new dish
// to write, or leftovers of a meal the day before (in this plan or already
// planned; others are dropped, at most 2). Only the asked cells count, each
// once.
export function readPlanAnswer(answer, { cells, recipes, entries = [] }) {
  const byName = new Map(recipes.map((recipe) => [recipe.name.trim().toLowerCase(), recipe]))
  const open = new Set(cells.map((cell) => `${cell.date}|${cell.slot}`))
  const meals = []
  for (const item of Array.isArray(answer?.plan) ? answer.plan : []) {
    if (!item || typeof item !== 'object' || typeof item.name !== 'string' || !item.name.trim()) continue
    const key = `${item.date}|${item.slot}`
    if (!open.has(key)) continue
    open.delete(key)
    const name = item.name.trim().slice(0, 200)
    const why = typeof item.why === 'string' ? item.why.trim().slice(0, 300) : ''
    const recipe = byName.get(name.toLowerCase()) ?? null
    if (item.leftovers === true) {
      const label = /^leftovers\b/i.test(name) ? name : `Leftovers: ${name}`
      meals.push({ date: item.date, slot: item.slot, kind: 'leftovers', name: label.slice(0, 200), why, slug: null, totalMinutes: null })
    } else if (recipe) {
      meals.push({ date: item.date, slot: item.slot, kind: 'recipe', name: recipe.name, why, slug: recipe.slug, totalMinutes: recipe.totalMinutes ?? null })
    } else {
      meals.push({ date: item.date, slot: item.slot, kind: 'new', name, why, slug: null, totalMinutes: null })
    }
  }
  const cookedOn = (date) => new Set([
    ...meals.filter((meal) => meal.date === date && meal.kind !== 'leftovers').map((meal) => meal.name.toLowerCase()),
    ...entries.filter((entry) => entry.date === date && entry.recipe).map((entry) => entry.recipe.name.toLowerCase())
  ])
  let leftovers = 0
  const kept = meals.filter((meal) => {
    if (meal.kind !== 'leftovers') return true
    const dish = meal.name.replace(/^leftovers\b\s*(of\s+|:\s*)?/i, '').trim().toLowerCase()
    return cookedOn(addDays(meal.date, -1)).has(dish) && ++leftovers <= 2
  })
  const order = (meal) => `${meal.date}|${cells.findIndex((cell) => cell.slot === meal.slot && cell.date === meal.date).toString().padStart(4, '0')}`
  return kept.sort((a, b) => order(a).localeCompare(order(b)))
}

// Library recipes that fit one of the meals, as the rules-only suggestions
// pick them: a breakfast for breakfast, a main, soup or salad for dinner.
// Recipes without a category fit anywhere.
export function fittingRecipes(recipes, cells) {
  const categories = new Set(cells.flatMap((cell) => slotCategories(cell.slot)))
  return recipes.filter((recipe) => !recipe.category || categories.has(recipe.category))
}

// The plan and meals cooked from two weeks before the first day to the last.
export function planWindow(days) {
  return { from: addDays(days[0], -RECENT_DAYS), to: days.at(-1) }
}
