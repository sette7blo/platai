// Pantry: what is in the kitchen. instruction.md section 10.
import { createPantryRepository } from '../db/repositories/pantry.js'
import { parseIngredientLine } from '../ingredients/parse.js'
import { canConvert, convert, getUnit } from '../ingredients/units.js'
import { foodCoreName, foodMatchKey, normalizeFoodName } from '../ingredients/food-names.js'
import { inTransaction } from '../db/transaction.js'
import { httpError } from '../shared/http.js'
import {
  MAX_ITEMS, MAX_QUANTITY, checkAmount, readFoodName, readNote, readQuantity, readStaple, readText, readUnit
} from './validation.js'

const MAX_REMOVE = 500
const MAX_ADD = 100

const round = (value) => Math.round(value * 1e6) / 1e6

function toItem(row) {
  return {
    id: Number(row.id),
    foodId: Number(row.food_id),
    food: row.food,
    category: row.category,
    quantity: row.quantity,
    unit: row.unit,
    note: row.note,
    staple: row.staple === 1,
    updatedAt: row.updated_at
  }
}

// Two amounts compare when both are counts (no unit) or their units convert.
function comparable(from, to) {
  if (from === null || to === null) return from === to
  return canConvert(from, to)
}

// Units like "pinch" or "to taste" say nothing about how much is there.
function measured(unit) {
  return unit === null || getUnit(unit)?.dimension !== 'none'
}

// Stock added to an item: amounts that compare are summed in the item's
// unit; otherwise the total is no longer known and it is "have some".
function sumAmounts(current, added) {
  if (current.quantity === null || added.quantity === null) return { quantity: null, unit: null }
  if (!comparable(added.unit, current.unit) || !measured(added.unit)) return { quantity: null, unit: null }
  const amount = added.unit === null ? added.quantity : convert(added.quantity, added.unit, current.unit)
  return { quantity: Math.min(round(current.quantity + amount), MAX_QUANTITY), unit: current.unit }
}

export function createPantryService(db, { ingredientService }) {
  const items = createPantryRepository(db)

  function requireItem(id) {
    const row = Number.isSafeInteger(id) ? items.getById(id) : null
    if (!row) throw httpError('Pantry item not found', 404)
    return row
  }

  function requireFood(foodId) {
    const food = ingredientService.getFood(foodId)
    if (!food) throw httpError('Food not found', 404)
    return food
  }

  function listItems({ q, staple } = {}) {
    const query = typeof q === 'string' ? q.replace(/\s+/g, ' ').trim().slice(0, 100) : ''
    const terms = query ? [...new Set([query, normalizeFoodName(query)])] : []
    const order = ingredientService.categories()
    const rank = (category) => {
      const index = order.indexOf(category)
      return index === -1 ? order.length : index
    }
    return items.list({ terms, staple })
      .map(toItem)
      .sort((a, b) => rank(a.category) - rank(b.category) || a.food.localeCompare(b.food, undefined, { sensitivity: 'base' }) || a.id - b.id)
  }

  function getItem(id) {
    return toItem(requireItem(id))
  }

  // Adds stock for a food: grocery check-off and POST /api/pantry. It goes to
  // the food's item, else to one under another name for the same thing
  // ("garlic" into "garlic clove"). Amounts that compare are summed in the
  // item's unit; otherwise the item becomes "have some", since the total is
  // no longer known.
  function addStock({ foodId, quantity = null, unit = null }) {
    requireFood(foodId)
    const current = findItemRow(foodId)
    if (!current) {
      if (items.count() >= MAX_ITEMS) throw httpError(`The pantry holds at most ${MAX_ITEMS} items`, 400)
      return { item: toItem(items.insert({ foodId, quantity, unit, note: null, staple: false })), created: true }
    }
    const row = items.update(Number(current.id), {
      ...sumAmounts(current, { quantity, unit }), note: current.note, staple: current.staple === 1
    })
    return { item: toItem(row), created: false }
  }

  // The item for a food: its own, else one whose food has the same match key
  // ("garlic clove" for garlic), else one for a name the recipe offers
  // instead ("or passata").
  function findItemRow(foodId, alternatives = []) {
    const own = items.getByFoodId(foodId)
    if (own) return own
    const names = [ingredientService.getFood(foodId)?.name, ...alternatives].filter(Boolean)
    if (!names.length) return null
    const byKey = new Map()
    for (const row of items.list({ terms: [] })) {
      const key = foodMatchKey(row.food)
      if (!byKey.has(key)) byKey.set(key, row)
    }
    for (const name of names) {
      const row = byKey.get(foodMatchKey(name))
      if (row) return row
    }
    return null
  }

  // Every food the pantry has, whatever its amount: "can make now" is
  // presence. A food counts under any name with the same match key.
  function listFoodIds() {
    const ids = items.listFoodIds()
    const keys = new Set(items.list({ terms: [] }).map((row) => foodMatchKey(row.food)))
    const alike = ingredientService.listFoods().filter((food) => keys.has(foodMatchKey(food.name))).map((food) => food.id)
    return [...new Set([...ids, ...alike])]
  }

  // Takes a cooked amount out of the pantry. Returns what changed, or null
  // when the item is left as it is: no item, a staple, "have some", a need
  // without an amount, or amounts that do not compare. An item that reaches
  // zero is removed (left: null).
  function useStock({ foodId, quantity = null, unit = null }) {
    const item = findItemRow(foodId)
    if (!item || item.staple === 1 || item.quantity === null || quantity === null) return null
    if (!comparable(unit, item.unit) || !measured(unit)) return null
    const take = unit === null ? quantity : convert(quantity, unit, item.unit)
    const left = round(item.quantity - take)
    const used = { quantity: round(Math.min(take, item.quantity)), unit: item.unit }
    if (left <= 0) {
      items.remove(Number(item.id))
      return { food: item.food, used, left: null }
    }
    const row = items.update(Number(item.id), { quantity: left, unit: item.unit, note: item.note, staple: false })
    return { food: row.food, used, left: { quantity: row.quantity, unit: row.unit } }
  }

  // Merging foods: an item moves to the other food, or is added to the item
  // already there (a staple when either was; the kept item's note first).
  function reassignFood(fromId, intoId) {
    const from = items.getByFoodId(fromId)
    if (!from) return
    const into = items.getByFoodId(intoId)
    if (!into) {
      items.moveToFood(Number(from.id), intoId)
      return
    }
    items.remove(Number(from.id))
    items.update(Number(into.id), {
      ...sumAmounts(into, from),
      note: into.note ?? from.note,
      staple: into.staple === 1 || from.staple === 1
    })
  }

  function readAddition(body) {
    if (body === null || typeof body !== 'object' || Array.isArray(body)) throw httpError('Body must be an object', 400)
    if (body.text !== undefined) {
      const line = parseIngredientLine(readText(body.text))
      if (!line.food) throw httpError('text must name a food', 400)
      const quantity = line.quantity === null ? null : readQuantity(line.quantity)
      return {
        food: line.food,
        quantity,
        unit: quantity === null ? null : line.unit,
        note: line.note ? readNote(line.note) : undefined,
        staple: undefined
      }
    }
    const quantity = body.quantity === undefined ? null : readQuantity(body.quantity)
    const unit = body.unit === undefined ? null : readUnit(body.unit)
    checkAmount(quantity, unit)
    return {
      food: readFoodName(body.food),
      quantity,
      unit,
      note: body.note === undefined ? undefined : readNote(body.note),
      staple: body.staple === undefined ? undefined : readStaple(body.staple)
    }
  }

  // Returns { item, created }: a food already in the pantry is added to.
  function addItem(body) {
    const addition = readAddition(body)
    const food = ingredientService.findOrCreateFood(addition.food)
    const { item, created } = addStock({ foodId: food.id, quantity: addition.quantity, unit: addition.unit })
    if (addition.note === undefined && addition.staple === undefined) return { item, created }
    const row = items.update(item.id, {
      quantity: item.quantity,
      unit: item.unit,
      note: addition.note === undefined ? item.note : addition.note,
      staple: addition.staple === undefined ? item.staple : addition.staple
    })
    return { item: toItem(row), created }
  }

  // Several lines at once, all or none: the review of a pantry photo.
  function addItems(body) {
    const list = body?.items
    if (!Array.isArray(list) || !list.length || list.length > MAX_ADD) throw httpError(`items must be a list of 1 to ${MAX_ADD} items`, 400)
    const added = inTransaction(db, () => list.map((entry, index) => {
      try {
        return addItem(entry)
      } catch (problem) {
        if (problem.statusCode === 400) problem.message = `Item ${index + 1}: ${problem.message}`
        throw problem
      }
    }))
    return { items: added.map((result) => result.item), created: added.filter((result) => result.created).length }
  }

  // Each name as the food catalog writes it, with its pantry item if there is
  // one, under that name or another with the same match key. Nothing is
  // created.
  function matchFoods(names) {
    const byKey = new Map()
    for (const row of items.list({ terms: [] })) {
      const key = foodMatchKey(row.food)
      if (!byKey.has(key)) byKey.set(key, toItem(row))
    }
    return names.map((name) => {
      const food = foodCoreName(name)
      return { food, item: byKey.get(foodMatchKey(food)) ?? null }
    })
  }

  function updateItem(id, changes) {
    const current = toItem(requireItem(id))
    if (changes === null || typeof changes !== 'object' || Array.isArray(changes)) throw httpError('Body must be an object', 400)
    const quantity = changes.quantity === undefined ? current.quantity : readQuantity(changes.quantity)
    // Clearing the quantity clears the unit with it: "have some".
    const unit = changes.unit !== undefined ? readUnit(changes.unit) : quantity === null ? null : current.unit
    checkAmount(quantity, unit)
    const row = items.update(id, {
      quantity,
      unit,
      note: changes.note === undefined ? current.note : readNote(changes.note),
      staple: changes.staple === undefined ? current.staple : readStaple(changes.staple)
    })
    return toItem(row)
  }

  function removeItem(id) {
    requireItem(id)
    items.remove(id)
  }

  // Ids no longer in the pantry are skipped: another device may have removed
  // them first.
  function removeItems(body) {
    const ids = body?.ids
    if (!Array.isArray(ids) || !ids.length || ids.length > MAX_REMOVE) throw httpError(`ids must be a list of 1 to ${MAX_REMOVE} item ids`, 400)
    if (!ids.every((id) => Number.isSafeInteger(id) && id > 0)) throw httpError('ids must be item ids', 400)
    return { removed: inTransaction(db, () => items.removeMany([...new Set(ids)])) }
  }

  function clearItems(body = {}) {
    const keepStaples = body?.keepStaples ?? false
    if (typeof keepStaples !== 'boolean') throw httpError('keepStaples must be true or false', 400)
    return { removed: items.clear({ keepStaples }) }
  }

  // How far the pantry covers a need, for the grocery list:
  // { covered: 'full' | 'partial' | 'none', remaining }. `remaining` is what
  // is still to buy, in the need's unit: the whole need when nothing is
  // there, null when nothing is left to buy or the need has no amount.
  function coverage({ foodId, quantity = null, unit = null, alternatives = [] }) {
    const row = findItemRow(foodId, alternatives)
    if (!row) {
      return { covered: 'none', remaining: quantity === null ? null : { quantity, unit } }
    }
    const full = { covered: 'full', remaining: null }
    if (row.staple === 1 || row.quantity === null || quantity === null) return full
    if (!comparable(row.unit, unit) || !measured(unit)) return full
    const have = unit === null ? row.quantity : convert(row.quantity, row.unit, unit)
    const missing = round(quantity - have)
    if (missing <= 0) return full
    return { covered: 'partial', remaining: { quantity: missing, unit } }
  }

  return { listItems, getItem, addItem, addItems, matchFoods, updateItem, removeItem, removeItems, clearItems, addStock, useStock, listFoodIds, coverage, reassignFood }
}
