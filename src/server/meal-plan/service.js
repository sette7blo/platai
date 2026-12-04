import { createPlanEntryRepository } from '../db/repositories/meal-plan/entries.js'
import { inTransaction } from '../db/transaction.js'
import { httpError } from '../shared/http.js'
import { toPlanRecipe } from './recipe-view.js'
import { RECENT_DAYS, suggestMeals } from './suggest.js'
import { createPlanTemplates } from './templates.js'
import { readDate, readNote, readRange, readServings, readSlot } from './validation.js'
import { addDays, startOfWeek } from './week.js'

// How far ahead Today looks for the next planned day.
const NEXT_DAY_WINDOW = 14
const MAX_BATCH = 100

export function createMealPlanService(db, { recipeService, profileService, pantryService = null }) {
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

  // Slots to suggest for, in profile order. Default: dinner, or else the
  // first visible slot that is not breakfast or a snack.
  function readSuggestSlots(value, slots) {
    if (value === undefined) {
      const visible = slots.filter((slot) => !slot.hidden)
      const fallback = visible.find((slot) => slot.key === 'dinner') ?? visible.find((slot) => !['breakfast', 'snack'].includes(slot.key)) ?? slots[0]
      return [fallback.key]
    }
    if (!Array.isArray(value) || !value.length) throw httpError('slots must be a list of meal slots', 400)
    const chosen = new Set(value.map((slot) => readSlot(slot, slots)))
    return slots.filter((slot) => chosen.has(slot.key)).map((slot) => slot.key)
  }

  // Proposes recipes for the empty slots of a range from today on. Writes
  // nothing: accepted entries are added with addEntries.
  function suggest(input = {}) {
    const { from, to } = readRange(input.from, input.to)
    const slots = readSuggestSlots(input.slots, profileService.getMealSlots())
    const seed = input.seed ?? 0
    if (!Number.isInteger(seed) || seed < 0 || seed > 2 ** 31) throw httpError('seed must be a whole number', 400)
    const today = profileService.today()
    const around = repository.listRange(addDays(from, -RECENT_DAYS), addDays(to, RECENT_DAYS))
    const taken = new Set(around.map((row) => `${row.date}|${row.slot}`))
    const cells = []
    for (let date = from < today ? today : from; date <= to; date = addDays(date, 1)) {
      for (const slot of slots) if (!taken.has(`${date}|${slot}`)) cells.push({ date, slot })
    }
    const result = suggestMeals({
      cells,
      candidates: recipeService.listPlanCandidates(),
      pantryFoodIds: pantryService ? pantryService.listFoodIds() : [],
      planned: around.filter((row) => row.recipe_id !== null).map((row) => ({ date: row.date, recipeId: Number(row.recipe_id) })),
      seed
    })
    const servings = profileService.getProfile().defaultServings
    return {
      from,
      to,
      slots,
      entries: result.entries.map((entry) => ({
        date: entry.date,
        slot: entry.slot,
        servings,
        recipe: toPlanRecipe(entry.recipe),
        reasons: entry.reasons,
        alternatives: entry.alternatives.map((choice) => ({ recipe: toPlanRecipe(choice.recipe), reasons: choice.reasons }))
      })),
      unfilled: result.unfilled
    }
  }

  // Several entries at once, all or none (accepting suggestions).
  function addEntries(input = {}) {
    const list = input.entries
    if (!Array.isArray(list) || !list.length || list.length > MAX_BATCH) {
      throw httpError(`entries must be a list of 1 to ${MAX_BATCH} entries`, 400)
    }
    return { entries: inTransaction(db, () => list.map((entry) => createEntry(entry ?? {}))) }
  }

  return { listEntries, getEntry, createEntry, addEntries, suggest, updateEntry, copyEntry, deleteEntry, clearRange, getToday, markCooked, ...templates }
}
