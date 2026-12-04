// Meal suggestions: rules over the library, the pantry and recent meals, no
// AI. Pure: the service gathers the data. instruction.md 8.4.
import { addDays, daysBetween } from './week.js'

// A recipe cooked or planned this close to a day is a repeat.
export const RECENT_DAYS = 14
const QUICK_MINUTES = 30
const LONG_MINUTES = 45
const ALTERNATIVES = 5

// Recipe categories that fit a slot; any other slot takes a meal.
const SLOT_CATEGORIES = {
  breakfast: ['breakfast'],
  snack: ['snack'],
  dessert: ['dessert']
}
const MEAL = ['main', 'soup', 'salad']

export function slotCategories(slot) {
  return SLOT_CATEGORIES[slot] ?? MEAL
}

// A number in [0, 1) from the seed and the recipe id: the same pair always
// gives the same number, another seed reorders close scores.
function jitter(seed, id) {
  let x = (Math.imul(seed + 1, 0x9e3779b1) ^ Math.imul(id, 0x85ebca6b)) >>> 0
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d) >>> 0
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b) >>> 0
  return ((x ^ (x >>> 16)) >>> 0) / 2 ** 32
}

function isWeekday(date) {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay()
  return day >= 1 && day <= 5
}

function plural(count, word) {
  return `${count} ${word}${count === 1 ? '' : 's'}`
}

function score(candidate, cell, { pantry, seed, previousMains }) {
  const reasons = []
  let points = jitter(seed, candidate.ref.id) * 12

  const missing = candidate.foodIds.filter((id) => !pantry.has(id)).length
  if (candidate.foodIds.length && !missing) {
    points += 40
    reasons.push('Everything is in the pantry')
  } else {
    points -= 6 * missing
    if (candidate.foodIds.length && missing <= 2) reasons.push(`Missing ${plural(missing, 'ingredient')}`)
  }

  if (candidate.favourite) {
    points += 20
    reasons.push('Favourite')
  }

  const since = candidate.lastCooked ? daysBetween(candidate.lastCooked, cell.date) : null
  const nearestPlan = candidate.planned.reduce((best, date) => Math.min(best, Math.abs(daysBetween(date, cell.date))), Infinity)
  if (Math.min(since ?? Infinity, nearestPlan) < RECENT_DAYS) {
    points -= 60
  } else if (since === null) {
    points += 6
    reasons.push('Not cooked yet')
  } else {
    points += Math.min(since / 7, 8)
    if (since >= 28) reasons.push(`Last cooked ${plural(Math.floor(since / 7), 'week')} ago`)
  }

  const minutes = candidate.ref.totalMinutes
  if (isWeekday(cell.date) && minutes !== null) {
    if (minutes > LONG_MINUTES) points -= 15
    else if (minutes <= QUICK_MINUTES) {
      points += 5
      reasons.push('Quick')
    }
  }

  if (candidate.mainFoodId !== null && previousMains.has(candidate.mainFoodId)) points -= 40
  return { points, reasons }
}

// `cells` are the empty { date, slot } places to fill, in order. `planned`
// are the plan's recipe entries around the range ({ date, recipeId }).
// Each cell gets the best recipe not used yet; a cell with no recipe left
// that fits its slot is returned in `unfilled`.
export function suggestMeals({ cells, candidates, pantryFoodIds, planned, seed = 0 }) {
  const pantry = new Set(pantryFoodIds)
  const byId = new Map(candidates.map((candidate) => [candidate.ref.id, { ...candidate, planned: [] }]))
  const mainsByDate = new Map()
  const noteMain = (date, recipeId) => {
    const main = byId.get(recipeId)?.mainFoodId
    if (main === null || main === undefined) return
    if (!mainsByDate.has(date)) mainsByDate.set(date, new Set())
    mainsByDate.get(date).add(main)
  }
  for (const entry of planned) {
    byId.get(entry.recipeId)?.planned.push(entry.date)
    noteMain(entry.date, entry.recipeId)
  }

  const rank = (cell) => {
    const fits = slotCategories(cell.slot)
    const state = { pantry, seed, previousMains: mainsByDate.get(addDays(cell.date, -1)) ?? new Set() }
    return [...byId.values()]
      .filter((candidate) => fits.includes(candidate.category))
      .map((candidate) => ({ candidate, ...score(candidate, cell, state) }))
      .sort((a, b) => b.points - a.points || a.candidate.ref.id - b.candidate.ref.id)
  }

  const used = new Set()
  const picks = []
  const unfilled = []
  for (const cell of cells) {
    const best = rank(cell).find((choice) => !used.has(choice.candidate.ref.id))
    if (!best) {
      unfilled.push(cell)
      continue
    }
    used.add(best.candidate.ref.id)
    noteMain(cell.date, best.candidate.ref.id)
    picks.push({ cell, best })
  }

  return {
    entries: picks.map(({ cell, best }) => ({
      ...cell,
      recipe: best.candidate.ref,
      reasons: best.reasons,
      alternatives: rank(cell)
        .filter((choice) => !used.has(choice.candidate.ref.id))
        .slice(0, ALTERNATIVES)
        .map((choice) => ({ recipe: choice.candidate.ref, reasons: choice.reasons }))
    })),
    unfilled
  }
}
