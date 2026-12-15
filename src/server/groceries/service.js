// The grocery list: generated from the meal plan, with what the pantry is
// assumed to cover set apart for a check, plus lines added by hand.
// instruction.md section 11.
import fs from 'node:fs'

import { createGroceryRepository } from '../db/repositories/groceries.js'
import { foodCoreName, noteAlternatives, pluralFoodName } from '../ingredients/food-names.js'
import { parseIngredientLine } from '../ingredients/parse.js'
import { addDays, startOfWeek } from '../meal-plan/week.js'
import { httpError } from '../shared/http.js'
import { addAmounts, formatAmount, mergeKey, mergeParts } from './merge.js'
import { MAX_LINES, checkAmount, readChecked, readDate, readQuantity, readText, readUnit } from './validation.js'

const CATEGORY_LABELS = new Map(JSON.parse(
  fs.readFileSync(new URL('../../shared/shopping-categories.json', import.meta.url), 'utf8')
).map((category) => [category.key, category.label]))

export function createGroceryService(db, { mealPlanService, recipeService, pantryService, ingredientService, profileService }) {
  const lines = createGroceryRepository(db)

  function requireRow(id) {
    const row = Number.isSafeInteger(id) ? lines.getById(id) : null
    if (!row) throw httpError('Grocery line not found', 404)
    return row
  }

  // Food names are read at display time, so a renamed food shows its new name.
  function namer() {
    const cache = new Map()
    return (foodId) => {
      if (!cache.has(foodId)) cache.set(foodId, ingredientService.getFood(foodId))
      return cache.get(foodId)
    }
  }

  // A counted line follows its count ("4 eggs"); any other generated line
  // reads as the recipes wrote the food ("berries", "2 cans tomatoes") while
  // that still names the catalog food, so a renamed or merged food shows its
  // new name.
  function foodName(row, food) {
    if (row.unit === null && row.quantity !== null) return row.quantity > 1 ? pluralFoodName(food.name) : food.name
    const written = row.manual === 0 && row.text && foodCoreName(row.text).toLowerCase() === food.name.toLowerCase()
    return written ? row.text : food.name
  }

  function toLine(row, unitSystem, foodOf) {
    const food = row.food_id === null ? null : foodOf(Number(row.food_id))
    return {
      id: Number(row.id),
      foodId: food ? food.id : null,
      food: food ? foodName(row, food) : null,
      category: food ? food.category : row.category,
      quantity: row.quantity,
      unit: row.unit,
      display: formatAmount(row.quantity, row.unit, unitSystem),
      text: row.text,
      checked: row.checked === 1,
      manual: row.manual === 1,
      sources: JSON.parse(row.sources),
      pantry: row.pantry_item_id !== null,
      pantryHas: row.pantry_quantity === null ? null : formatAmount(row.pantry_quantity, row.unit, unitSystem)
    }
  }

  function sortLines(list) {
    const order = ingredientService.categories()
    const rank = (category) => {
      const index = order.indexOf(category)
      return index === -1 ? order.length : index
    }
    const name = (line) => line.food ?? line.text
    return list.sort((a, b) => rank(a.category) - rank(b.category) ||
      name(a).localeCompare(name(b), undefined, { sensitivity: 'base' }) || a.id - b.id)
  }

  function currentLines() {
    const unitSystem = profileService.getUnitSystem()
    const foodOf = namer()
    return sortLines(lines.list().map((row) => toLine(row, unitSystem, foodOf)))
  }

  function listLines() {
    return { lines: currentLines(), range: lines.getRange() }
  }

  function getLine(id) {
    return toLine(requireRow(id), profileService.getUnitSystem(), namer())
  }

  // Default: today to the end of the profile's week; `to` alone starts today,
  // `from` alone runs to the end of that week.
  function readGenerateRange({ from, to }) {
    const start = from === undefined ? profileService.today() : readDate(from, 'from')
    const end = to === undefined ? addDays(startOfWeek(start, profileService.getWeekStart()), 6) : readDate(to, 'to')
    return { from: start, to: end }
  }

  // The plan's recipes, scaled to their servings, merged by food. A food the
  // pantry covers keeps the item assumed to cover it, unless that is a staple
  // (left out); a partly covered one is the rest to buy, with what the
  // pantry has. Optional lines and lines without a food are left out.
  function plannedGroups(range) {
    const { entries } = mealPlanService.listEntries(range)
    const planned = entries.filter((entry) => entry.recipe !== null)
    const recipes = recipeService.getIngredientLines(planned.map((entry) => entry.recipe.slug))
    const parts = []
    // Foods a line offers instead ("or passata"), by food: any of them in the
    // pantry covers it.
    const alternatives = new Map()
    for (const entry of planned) {
      const recipe = recipes.get(entry.recipe.slug)
      if (!recipe) continue
      const factor = entry.servings / recipe.servings
      const source = { entryId: entry.id, recipeId: recipe.id, date: entry.date }
      for (const line of recipe.lines) {
        if (line.optional || line.foodId === null) continue
        const offered = noteAlternatives(line.note)
        if (offered.length) alternatives.set(line.foodId, [...(alternatives.get(line.foodId) ?? []), ...offered])
        const amount = line.quantityMax ?? line.quantity
        const quantity = amount === null ? null : amount * factor
        parts.push({ foodId: line.foodId, foodText: line.foodText, quantity, unit: quantity === null ? null : line.unit, source })
      }
    }
    const groups = []
    for (const group of mergeParts(parts)) {
      const cover = pantryService.coverage({ foodId: group.foodId, quantity: group.quantity, unit: group.unit, alternatives: alternatives.get(group.foodId) ?? [] })
      if (cover.covered === 'full' && cover.staple) continue
      if (cover.covered === 'full') groups.push({ ...group, pantryItemId: cover.itemId })
      else if (cover.covered === 'partial') groups.push({ ...group, quantity: cover.remaining.quantity, pantryQuantity: cover.have.quantity })
      else groups.push(group)
    }
    return groups
  }

  // Replaces the generated lines. A line keeps its check when its key was
  // checked before; a manual line for the same key takes its place.
  function generate(input = {}) {
    const range = readGenerateRange(input)
    const groups = plannedGroups(range)
    const foodOf = namer()
    lines.transaction(() => {
      const before = lines.list()
      const checked = new Set(before.filter((row) => row.manual === 0 && row.checked === 1).map((row) => row.merge_key))
      const manual = new Set(before.filter((row) => row.manual === 1 && row.merge_key !== null).map((row) => row.merge_key))
      lines.removeGenerated()
      for (const group of groups) {
        if (manual.has(group.key)) continue
        const food = foodOf(group.foodId)
        lines.insert({
          foodId: group.foodId,
          quantity: group.quantity,
          unit: group.unit,
          text: group.written ?? food?.name ?? '',
          category: food?.category ?? 'other',
          checked: checked.has(group.key),
          manual: false,
          mergeKey: group.key,
          sources: group.sources,
          pantryItemId: group.pantryItemId ?? null,
          pantryQuantity: group.pantryQuantity ?? null
        })
      }
      lines.setRange(range.from, range.to)
    })
    return listLines()
  }

  // A typed line, parsed like an ingredient line. Text that names no food is
  // kept as it is.
  function parseText(text) {
    const parsed = parseIngredientLine(text)
    if (!parsed.food) return { foodId: null, quantity: null, unit: null, text, category: 'other', mergeKey: null }
    const food = ingredientService.findOrCreateFood(parsed.food)
    const amount = parsed.quantityMax ?? parsed.quantity
    const quantity = amount === null ? null : readQuantity(amount)
    const unit = quantity === null ? null : parsed.unit
    return { foodId: food.id, quantity, unit, text, category: food.category, mergeKey: mergeKey(food.id, quantity, unit) }
  }

  function addLine(body) {
    const fields = parseText(readText(body.text))
    if (lines.count() >= MAX_LINES) throw httpError(`The grocery list holds at most ${MAX_LINES} lines`, 400)
    return getLine(Number(lines.insert({ ...fields, checked: false, manual: true }).id))
  }

  // Checking a line with a food can add it to the pantry, unless the pantry
  // is what covers it; unchecking leaves the pantry alone. Editing a
  // generated line makes it a manual line to buy.
  function updateLine(id, changes) {
    const row = requireRow(id)
    let next = {
      foodId: row.food_id === null ? null : Number(row.food_id),
      quantity: row.quantity,
      unit: row.unit,
      text: row.text,
      category: row.category,
      checked: row.checked === 1,
      manual: row.manual === 1,
      mergeKey: row.merge_key,
      pantryItemId: row.pantry_item_id === null ? null : Number(row.pantry_item_id),
      pantryQuantity: row.pantry_quantity
    }
    const edited = changes.text !== undefined || changes.quantity !== undefined || changes.unit !== undefined
    if (changes.text !== undefined) next = { ...next, ...parseText(readText(changes.text)) }
    if (changes.quantity !== undefined) next.quantity = readQuantity(changes.quantity)
    if (changes.unit !== undefined) next.unit = readUnit(changes.unit)
    else if (changes.quantity === null) next.unit = null
    if (edited) {
      checkAmount(next.quantity, next.unit)
      next.manual = true
      next.pantryItemId = null
      next.pantryQuantity = null
      if (next.foodId !== null) next.mergeKey = mergeKey(next.foodId, next.quantity, next.unit)
    }
    const nowChecked = changes.checked === undefined ? next.checked : readChecked(changes.checked)
    const stock = nowChecked && !next.checked && next.foodId !== null && next.pantryItemId === null && profileService.getProfile().addCheckedGroceriesToPantry
    next.checked = nowChecked
    lines.transaction(() => {
      lines.update(id, next)
      if (stock) pantryService.addStock({ foodId: next.foodId, quantity: next.quantity, unit: next.unit })
    })
    return getLine(id)
  }

  // Merging foods: lines move to the other food; a generated line that now
  // shares its key with one already there is added to it.
  function reassignFood(fromId, intoId) {
    for (const row of lines.listByFood(fromId)) {
      const key = row.merge_key === null ? null : mergeKey(intoId, row.quantity, row.unit)
      const sources = JSON.parse(row.sources)
      const target = row.manual === 0
        ? lines.listByFood(intoId).find((other) => other.manual === 0 && other.merge_key === key)
        : null
      if (!target) {
        lines.relink(Number(row.id), { foodId: intoId, mergeKey: key, quantity: row.quantity, unit: row.unit, sources, checked: row.checked === 1 })
        continue
      }
      const targetSources = JSON.parse(target.sources)
      const seen = new Set(targetSources.map((source) => source.entryId))
      lines.remove(Number(row.id))
      lines.relink(Number(target.id), {
        foodId: intoId,
        mergeKey: key,
        ...addAmounts(target, row),
        sources: [...targetSources, ...sources.filter((source) => !seen.has(source.entryId))],
        checked: target.checked === 1 && row.checked === 1
      })
    }
  }

  // "Need it" on a line from the pantry: the item is not there after all. It
  // leaves the pantry, and every line it was assumed to cover is to buy.
  function needLine(id) {
    const row = requireRow(id)
    if (row.pantry_item_id === null) throw httpError('Only a line from the pantry can be needed', 400)
    const itemId = Number(row.pantry_item_id)
    lines.transaction(() => {
      pantryService.removeItems({ ids: [itemId] })
      lines.releasePantryItem(itemId)
    })
    return listLines()
  }

  // "All good": every line from the pantry is there.
  function confirmPantry() {
    return { confirmed: lines.confirmPantry() }
  }

  function removeLine(id) {
    requireRow(id)
    lines.remove(id)
  }

  function clearChecked() {
    return { removed: lines.removeChecked() }
  }

  // Empties the list, lines added by hand too.
  function clearAll() {
    return { removed: lines.transaction(() => lines.removeAll()) }
  }

  // Unchecked lines to buy as plain text, grouped under category headings.
  // Lines from the pantry stay out: the export is for the shop.
  function exportText() {
    const sections = []
    for (const line of currentLines()) {
      if (line.checked || line.pantry) continue
      const label = CATEGORY_LABELS.get(line.category) ?? 'Other'
      if (sections.at(-1)?.label !== label) sections.push({ label, items: [] })
      // A line typed by hand reads as it was typed.
      const item = line.manual || line.food === null ? line.text : `${line.display} ${line.food}`.trim()
      sections.at(-1).items.push(`- ${item}`)
    }
    return sections.map((section) => `${section.label}\n${section.items.join('\n')}`).join('\n\n') + (sections.length ? '\n' : '')
  }

  return { listLines, getLine, generate, addLine, updateLine, needLine, confirmPantry, removeLine, clearChecked, clearAll, exportText, reassignFood }
}
