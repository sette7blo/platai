import { createPlanEntryRepository } from '../db/repositories/meal-plan/entries.js'
import { inTransaction } from '../db/transaction.js'
import { httpError } from '../shared/http.js'
import { toPlanRecipe } from './recipe-view.js'
import { createPlanTemplates } from './templates.js'
import { readDate, readNote, readRange, readServings, readSlot } from './validation.js'
import { addDays, startOfWeek } from './week.js'

// How far ahead Today looks for the next planned day.
const NEXT_DAY_WINDOW = 14

export function createMealPlanService(db, { recipeService, profileService }) {
  const repository = createPlanEntryRepository(db)
  const templates = createPlanTemplates(db, { recipeService, profileService })

  function requireRow(id) {
    const row = Number.isInteger(id) ? repository.get(id) : null
    if (!row) throw httpError('Plan entry not found', 404)
    return row
  }

  // Entries sort by date, then the profile's slot order (unknown slots last),
  // then position within the slot.
  function toEntries(rows) {
    const refs = recipeService.getRecipeRefs(rows.filter((row) => row.recipe_id !== null).map((row) => row.recipe_id))
    const order = new Map(profileService.getMealSlots().map((slot, index) => [slot.key, index]))
    const rank = (slot) => order.get(slot) ?? order.size
    return [...rows]
      .sort((a, b) => a.date.localeCompare(b.date) || rank(a.slot) - rank(b.slot) || a.slot.localeCompare(b.slot) || a.position - b.position || a.id - b.id)
      .map((row) => {
        const recipe = row.recipe_id === null ? null : toPlanRecipe(refs.get(Number(row.recipe_id)))
        return {
          id: Number(row.id),
          date: row.date,
          slot: row.slot,
          position: Number(row.position),
          servings: row.servings,
          note: row.note,
          recipe,
          cooked: row.cook_log_id !== null && row.cook_log_id !== undefined
        }
      })
  }

  function getEntry(id) {
    return toEntries([requireRow(id)])[0]
  }

  function plannableRecipe(slug) {
    if (typeof slug !== 'string' || !slug) throw httpError('recipe must be a recipe slug', 400)
    let ref
    try {
      ref = recipeService.getRecipeRef(slug)
    } catch (error) {
      if (error.statusCode === 404) throw httpError(`recipe "${slug}" does not exist`, 400)
      throw error
    }
    if (ref.archived) throw httpError(`recipe "${slug}" is archived`, 400)
    return ref
  }

  function currentWeek() {
    const from = startOfWeek(profileService.today(), profileService.getWeekStart())
    return { from, to: addDays(from, 6) }
  }

  function listEntries({ from, to } = {}) {
    const range = from === undefined && to === undefined ? currentWeek() : readRange(from, to)
    return { ...range, entries: toEntries(repository.listRange(range.from, range.to)) }
  }

  function createEntry(input) {
    const slots = profileService.getMealSlots()
    const date = readDate(input.date, 'date')
    const slot = readSlot(input.slot, slots)
    const note = input.note === undefined ? null : readNote(input.note)
    if (input.recipe === undefined || input.recipe === null) {
      if (!note) throw httpError('An entry needs a recipe or a note', 400)
      return getEntry(repository.insert({ date, slot, note }))
    }
    const recipe = plannableRecipe(input.recipe)
    const servings = input.servings === undefined ? profileService.getProfile().defaultServings : readServings(input.servings)
    return getEntry(repository.insert({ date, slot, recipeId: recipe.id, servings, note }))
  }

  function updateEntry(id, input) {
    const row = requireRow(id)
    if (input.recipe !== undefined) throw httpError('The recipe of an entry cannot be changed; remove it and add another', 400)
    const changes = {}
    if (input.date !== undefined) changes.date = readDate(input.date, 'date')
    if (input.slot !== undefined) changes.slot = readSlot(input.slot, profileService.getMealSlots())
    if (input.note !== undefined) changes.note = readNote(input.note)
    if (input.servings !== undefined) {
      if (row.recipe_id === null) throw httpError('A note entry has no servings', 400)
      changes.servings = readServings(input.servings)
    }
    if (row.recipe_id === null && changes.note === null) throw httpError('A note entry needs its note', 400)
    repository.update(id, changes)
    return getEntry(id)
  }

  function copyEntry(id, input) {
    const row = requireRow(id)
    const date = readDate(input.date, 'date')
    const slot = readSlot(input.slot, profileService.getMealSlots())
    if (row.recipe_id !== null) {
      const ref = recipeService.getRecipeRefs([row.recipe_id]).get(Number(row.recipe_id))
      if (!ref || ref.archived) throw httpError('The recipe of this entry is archived', 400)
    }
    return getEntry(repository.insert({ date, slot, recipeId: row.recipe_id, servings: row.servings, note: row.note }))
  }

  // Logs the entry's recipe as cooked on the entry's date (today, if the entry
  // is still ahead) and links the log entry. Both writes commit together.
  function markCooked(id, input) {
    const row = requireRow(id)
    if (row.recipe_id === null) throw httpError('A note entry cannot be marked cooked', 400)
    if (row.cook_log_id !== null) throw httpError('This entry is already marked cooked', 409)
    const ref = recipeService.getRecipeRefs([row.recipe_id]).get(Number(row.recipe_id))
    const today = profileService.today()
    const usePantry = recipeService.readUsePantry(input.usePantry)
    const result = inTransaction(db, () => {
      const log = recipeService.logCooked(ref.slug, {
        date: row.date > today ? today : row.date,
        servings: row.servings,
        note: input.note,
        rating: input.rating
      })
      repository.setCookLog(id, log.id)
      return { entry: getEntry(id), cookLog: log }
    })
    // After the cook is saved: the pantry never undoes it.
    return { ...result, pantry: recipeService.takeFromPantry(ref.slug, row.servings, usePantry) }
  }

  function deleteEntry(id) {
    requireRow(id)
    repository.remove(id)
  }

  function clearRange(input) {
    const { from, to } = readRange(input.from, input.to)
    return { removed: repository.removeRange(from, to) }
  }

  // Today's entries; when there are none, the next planned day within two weeks.
  function getToday() {
    const date = profileService.today()
    const entries = toEntries(repository.listRange(date, date))
    let next = null
    if (!entries.length) {
      const nextDate = repository.firstDateWithEntries(date, addDays(date, NEXT_DAY_WINDOW))
      if (nextDate) next = { date: nextDate, entries: toEntries(repository.listRange(nextDate, nextDate)) }
    }
    return { date, entries, next }
  }

  return { listEntries, getEntry, createEntry, updateEntry, copyEntry, deleteEntry, clearRange, getToday, markCooked, ...templates }
}
