// Week templates: save seven days of the plan, apply them to another week.
// instruction.md section 8.2.

import { createPlanEntryRepository } from '../db/repositories/meal-plan/entries.js'
import { createPlanTemplateRepository } from '../db/repositories/meal-plan/templates.js'
import { inTransaction } from '../db/repositories/meal-plan/transaction.js'
import { httpError } from '../shared/http.js'
import { toPlanRecipe } from './recipe-view.js'
import { readDate } from './validation.js'
import { addDays, daysBetween } from './week.js'

const MAX_TEMPLATES = 100
const MAX_NAME = 80

function readName(value) {
  if (typeof value !== 'string') throw httpError('name must be text', 400)
  const name = value.replace(/\s+/g, ' ').trim()
  if (!name) throw httpError('name is required', 400)
  if (name.length > MAX_NAME) throw httpError(`name must be at most ${MAX_NAME} characters`, 400)
  return name
}

export function createPlanTemplates(db, { recipeService, profileService }) {
  const templates = createPlanTemplateRepository(db)
  const entries = createPlanEntryRepository(db)

  function requireRow(id) {
    const row = Number.isInteger(id) ? templates.get(id) : null
    if (!row) throw httpError('Template not found', 404)
    return row
  }

  function availableName(name, exceptId) {
    if (templates.nameTaken(name, exceptId)) throw httpError(`A template named "${name}" already exists`, 409)
    return name
  }

  function toTemplate(row) {
    const rows = templates.listEntries(row.id)
    const refs = recipeService.getRecipeRefs(rows.filter((entry) => entry.recipe_id !== null).map((entry) => entry.recipe_id))
    return {
      id: Number(row.id),
      name: row.name,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      entries: rows.map((entry) => ({
        day: Number(entry.day),
        slot: entry.slot,
        position: Number(entry.position),
        servings: entry.servings,
        note: entry.note,
        recipe: entry.recipe_id === null ? null : toPlanRecipe(refs.get(Number(entry.recipe_id)))
      }))
    }
  }

  function listTemplates() {
    return {
      templates: templates.list().map((row) => ({
        id: Number(row.id),
        name: row.name,
        entryCount: Number(row.entry_count),
        createdAt: row.created_at
      }))
    }
  }

  function getTemplate(id) {
    return toTemplate(requireRow(id))
  }

  // Saves the seven days starting at `from`.
  function saveTemplate(input) {
    const name = availableName(readName(input.name), null)
    const from = readDate(input.from, 'from')
    if (templates.count() >= MAX_TEMPLATES) throw httpError(`At most ${MAX_TEMPLATES} templates can be saved`, 409)
    const week = entries.listRange(from, addDays(from, 6))
    if (!week.length) throw httpError('This week has no entries to save', 400)
    const id = templates.insert(name, week.map((row) => ({
      day: daysBetween(from, row.date),
      slot: row.slot,
      position: Number(row.position),
      recipeId: row.recipe_id,
      servings: row.servings,
      note: row.note
    })))
    return getTemplate(id)
  }

  function renameTemplate(id, input) {
    requireRow(id)
    templates.rename(id, availableName(readName(input.name), id))
    return getTemplate(id)
  }

  function deleteTemplate(id) {
    requireRow(id)
    templates.remove(id)
  }

  // Adds the template's entries to the seven days starting at `from`, after any
  // entries already there; `replace` clears those days first. Entries whose
  // recipe is archived or whose slot left the profile are skipped and reported.
  function applyTemplate(id, input) {
    const template = getTemplate(id)
    const from = readDate(input.from, 'from')
    if (input.replace !== undefined && typeof input.replace !== 'boolean') throw httpError('replace must be true or false', 400)
    const slots = new Set(profileService.getMealSlots().map((slot) => slot.key))
    const rows = templates.listEntries(id)
    const skipped = []
    let added = 0

    inTransaction(db, () => {
      if (input.replace) entries.removeRange(from, addDays(from, 6))
      template.entries.forEach((entry, index) => {
        const date = addDays(from, entry.day)
        const reason = !slots.has(entry.slot) ? 'slot' : entry.recipe?.archived ? 'archived' : null
        if (reason) {
          skipped.push({ date, slot: entry.slot, recipe: entry.recipe?.slug ?? null, note: entry.note, reason })
          return
        }
        entries.insert({ date, slot: entry.slot, recipeId: rows[index].recipe_id, servings: entry.servings, note: entry.note })
        added += 1
      })
    })
    return { added, skipped }
  }

  return { listTemplates, getTemplate, saveTemplate, renameTemplate, deleteTemplate, applyTemplate }
}
