import { createRecipeStore } from '../db/repositories/recipes/store.js'
import { createRecipeSearch } from '../db/repositories/recipes/search.js'
import { inTransaction } from '../db/transaction.js'
import { httpError } from '../shared/http.js'
import { foodCoreName, normalizeFoodName, pluralFoodName } from '../ingredients/food-names.js'
import { createCookLog } from './cook-log.js'
import { toSchemaOrg } from './export.js'
import { resolveImage, storeImage } from './media.js'
import { uniqueSlug } from './slug.js'
import { RECIPE_CATEGORIES, validateRecipe } from './validation.js'

const SORTS = ['name', 'newest', 'recent', 'most']
const MAX_LIMIT = 200

function totalMinutes(row) {
  if (row.total_minutes !== null) return row.total_minutes
  if (row.prep_minutes === null && row.cook_minutes === null) return null
  return (row.prep_minutes ?? 0) + (row.cook_minutes ?? 0)
}

function toSummary(row, tags) {
  return {
    id: Number(row.id),
    slug: row.slug,
    name: row.name,
    description: row.description,
    servings: row.servings,
    prepMinutes: row.prep_minutes,
    cookMinutes: row.cook_minutes,
    totalMinutes: totalMinutes(row),
    category: row.category,
    cuisine: row.cuisine,
    tags,
    image: row.image,
    favourite: row.favourite === 1,
    rating: row.rating,
    calories: row.calories ?? null,
    caloriesEstimated: row.calories_estimated === 1,
    archived: row.archived_at !== null,
    archivedAt: row.archived_at,
    lastCooked: row.last_cooked ?? null,
    cookCount: Number(row.cook_count ?? 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

function readInteger(value, field, min, max) {
  if (value === null || value === '') return undefined
  const number = Number(value)
  if (!Number.isInteger(number) || number < min || number > max) throw httpError(`${field} must be a whole number from ${min} to ${max}`, 400)
  return number
}

function readFlag(value) {
  return value === '1' || value === 'true'
}

// Today's date in UTC, for callers (tests) that pass no profile clock.
const utcToday = () => new Date().toISOString().slice(0, 10)

// `pantryService` and `pantrySetting` (the profile's removeUsedFromPantry,
// passed in by app.js) let a cook take its amounts from the pantry (ADR 005).
export function createRecipeService(db, { ingredientService, pantryService = null, pantrySetting = () => 'never', dataDir, today = utcToday }) {
  const store = createRecipeStore(db)
  const search = createRecipeSearch(db)

  function requireRow(slug) {
    const row = typeof slug === 'string' ? store.getBySlug(slug) : null
    if (!row) throw httpError('Recipe not found', 404)
    return row
  }

  function tagsById(ids) {
    const map = new Map(ids.map((id) => [id, []]))
    for (const row of store.listTags(ids)) map.get(Number(row.recipe_id)).push(row.tag)
    return map
  }

  function toRecipe(row) {
    const id = Number(row.id)
    const foods = new Map()
    const foodName = (foodId) => {
      if (!foods.has(foodId)) foods.set(foodId, ingredientService.getFood(foodId)?.name ?? null)
      return foods.get(foodId)
    }
    return {
      ...toSummary(row, tagsById([id]).get(id)),
      yieldText: row.yield_text,
      ingredients: store.listIngredients(id).map((line) => {
        const name = line.food_id === null ? null : foodName(Number(line.food_id))
        // The food as the recipe wrote it ("minced garlic", "red pepper
        // flakes") while it still names the catalog food ("garlic"), so a
        // renamed or merged food shows its new name; a counted line ("3 large
        // eggs") is made singular or plural by its count.
        const counted = line.unit === null && line.quantity !== null
        const written = line.food_text && foodCoreName(line.food_text).toLowerCase() === name?.toLowerCase() ? line.food_text : null
        const shown = written ?? name
        const food = shown === null ? null : counted ? normalizeFoodName(shown) : shown
        return {
          group: line.group_name,
          quantity: line.quantity,
          quantityMax: line.quantity_max,
          unit: line.unit,
          foodId: line.food_id === null ? null : Number(line.food_id),
          food,
          // For counted lines ("3 eggs"), which scaling can turn plural.
          foodPlural: food === null ? null : pluralFoodName(normalizeFoodName(food)),
          note: line.note,
          optional: line.optional === 1,
          original: line.original
        }
      }),
      steps: JSON.parse(row.steps),
      sourceUrl: row.source_url,
      sourceName: row.source_name,
      notes: row.notes
    }
  }

  // Foods are found or created before the recipe transaction; a food left
  // unused by a failed save is harmless and reused next time.
  function resolveFoods(lines) {
    return lines.map((line) => {
      // The food text is kept as written next to the catalog link.
      const foodText = line.food ? line.food.replace(/\s+/g, ' ').trim() : null
      if (line.foodId !== null) {
        if (!ingredientService.getFood(line.foodId)) throw httpError(`ingredients foodId ${line.foodId} does not exist`, 400)
        return { ...line, foodText }
      }
      return { ...line, foodText, foodId: line.food ? ingredientService.findOrCreateFood(line.food).id : null }
    })
  }

  function splitInput(data) {
    const { ingredients, tags, archived, ...fields } = data
    return { fields, ingredients: ingredients && resolveFoods(ingredients), tags, archived }
  }

  // `image` is an already stored image (from an import); one that no longer
  // exists is dropped rather than blocking the recipe.
  function createRecipe(input, { image } = {}) {
    const data = validateRecipe(input, { partial: false })
    const parts = splitInput(data)
    if (image && resolveImage(dataDir, image)) parts.fields.image = image
    const slug = uniqueSlug(data.name, store.slugExists)
    store.insert({ slug, ...parts, ingredients: parts.ingredients ?? [], tags: parts.tags ?? [], archived: parts.archived })
    return toRecipe(store.getBySlug(slug))
  }

  function getRecipe(slug) {
    return toRecipe(requireRow(slug))
  }

  function updateRecipe(slug, input) {
    const row = requireRow(slug)
    const data = validateRecipe(input, { partial: true })
    store.update(Number(row.id), splitInput(data))
    return toRecipe(store.getBySlug(slug))
  }

  // Plan entries reference recipes with ON DELETE RESTRICT, so the database
  // refuses the delete and recipes never reads the plan's tables.
  function deleteRecipe(slug) {
    const id = Number(requireRow(slug).id)
    try {
      store.remove(id)
    } catch (error) {
      if (/FOREIGN KEY constraint failed/.test(error.message)) {
        throw httpError('This recipe is in the meal plan or cook log. Archive it instead, or remove it from the plan first', 409)
      }
      throw error
    }
  }

  function toRef(row) {
    return {
      id: Number(row.id),
      slug: row.slug,
      name: row.name,
      image: row.image,
      totalMinutes: totalMinutes(row),
      servings: row.servings,
      archived: row.archived_at !== null
    }
  }

  // The short form other features show (plan entries, templates).
  function getRecipeRef(slug) {
    return toRef(requireRow(slug))
  }

  function getRecipeRefs(ids) {
    const unique = [...new Set(ids.map(Number))]
    return new Map(store.listByIds(unique).map((row) => [Number(row.id), toRef(row)]))
  }

  // Structured lines for the grocery list, by slug: Map slug -> { id,
  // servings, lines }. Unknown slugs are left out.
  function getIngredientLines(slugs) {
    const result = new Map()
    for (const slug of new Set(slugs)) {
      const row = store.getBySlug(slug)
      if (!row) continue
      const lines = store.listIngredients(Number(row.id)).map((line) => ({
        foodId: line.food_id === null ? null : Number(line.food_id),
        // The food as the recipe wrote it ("tomatoes"), or null.
        foodText: line.food_text ?? null,
        quantity: line.quantity,
        quantityMax: line.quantity_max,
        unit: line.unit,
        note: line.note ?? null,
        optional: line.optional === 1
      }))
      result.set(slug, { id: Number(row.id), servings: row.servings, lines })
    }
    return result
  }

  // What meal suggestions weigh, for every active recipe: its short form,
  // category, favourite, last cook date, required foods and main protein
  // (the first required food in the meat category).
  function listPlanCandidates() {
    const { recipes, lines } = store.listCandidates()
    const foods = new Map()
    for (const line of lines) {
      const id = Number(line.recipe_id)
      if (!foods.has(id)) foods.set(id, { ids: [], main: null })
      const entry = foods.get(id)
      const foodId = Number(line.food_id)
      if (!entry.ids.includes(foodId)) entry.ids.push(foodId)
      if (entry.main === null && line.food_category === 'meat') entry.main = foodId
    }
    return recipes.map((row) => {
      const entry = foods.get(Number(row.id)) ?? { ids: [], main: null }
      return {
        ref: toRef(row),
        category: row.category,
        favourite: row.favourite === 1,
        lastCooked: row.last_cooked ?? null,
        foodIds: entry.ids,
        mainFoodId: entry.main
      }
    })
  }

  // The file is written before the recipe changes; if saving the reference
  // fails, the unreferenced file is swept later.
  function setImage(slug, buffer) {
    const row = requireRow(slug)
    const image = storeImage(dataDir, buffer)
    store.update(Number(row.id), { fields: { image } })
    return toRecipe(store.getBySlug(slug))
  }

  function removeImage(slug) {
    const row = requireRow(slug)
    store.update(Number(row.id), { fields: { image: null } })
    return toRecipe(store.getBySlug(slug))
  }

  // schema.org JSON; personal notes only when asked for.
  function exportRecipe(slug, options) {
    return toSchemaOrg(getRecipe(slug), options)
  }

  function exportLibrary({ includeArchived = false, ...options } = {}) {
    return store.listSlugs({ includeArchived }).map((slug) => exportRecipe(slug, options))
  }

  // Stores an image for a recipe that does not exist yet (an import draft).
  function storeImageFile(buffer) {
    return storeImage(dataDir, buffer)
  }

  // Whether a /media/recipes/ path names a stored image.
  function hasImageFile(url) {
    return resolveImage(dataDir, url) !== null
  }

  // Recipes with the same source URL or the same name, case and spacing aside.
  function findDuplicates({ sourceUrl, name }) {
    const normalizedName = String(name ?? '').replace(/\s+/g, ' ').trim().toLowerCase()
    return store.findDuplicates({ sourceUrl: sourceUrl ?? null, normalizedName })
  }

  // Every image URL a recipe uses, for the media sweep.
  function listImageUrls() {
    return store.listImages()
  }

  // `query` holds raw query-string values.
  function listRecipes(query = {}) {
    const q = typeof query.q === 'string' ? query.q.replace(/\s+/g, ' ').trim().slice(0, 100) : ''
    const category = query.category || undefined
    if (category && !RECIPE_CATEGORIES.includes(category)) {
      throw httpError(`category must be one of: ${RECIPE_CATEGORIES.join(', ')}`, 400)
    }
    const sort = query.sort || 'name'
    if (!SORTS.includes(sort)) throw httpError(`sort must be one of: ${SORTS.join(', ')}`, 400)

    const foodIds = q ? ingredientService.listFoods({ q }).slice(0, 500).map((food) => food.id) : []
    const { rows, total } = search.list({
      q,
      foodIds,
      category,
      tag: query.tag ? query.tag.trim().toLowerCase() : undefined,
      favourite: readFlag(query.favourite),
      pantryFoodIds: readFlag(query.canMake) ? pantryService?.listFoodIds() ?? [] : undefined,
      maxMinutes: readInteger(query.maxMinutes ?? null, 'maxMinutes', 0, 10000),
      archived: readFlag(query.archived),
      sort,
      limit: readInteger(query.limit ?? null, 'limit', 1, MAX_LIMIT) ?? 50,
      offset: readInteger(query.offset ?? null, 'offset', 0, Number.MAX_SAFE_INTEGER) ?? 0
    })
    const tags = tagsById(rows.map((row) => Number(row.id)))
    return { recipes: rows.map((row) => toSummary(row, tags.get(Number(row.id)))), total }
  }

  const cookLog = createCookLog(db, { requireRow, refsByIds: getRecipeRefs, today })

  // `usePantry` from a cooked request: true, false, or left to the setting.
  function readUsePantry(value) {
    if (value === undefined || value === null) return undefined
    if (typeof value !== 'boolean') throw httpError('usePantry must be true or false', 400)
    return value
  }

  // Takes a cooked recipe's amounts out of the pantry: each required line with
  // a food, scaled to the servings cooked, ranges at their upper end. Runs
  // after the cook is logged; a failure is reported, never thrown, and leaves
  // the pantry as it was. Returns { used } or { used: [], error }, or null
  // when the pantry is not used.
  function takeFromPantry(slug, servings, usePantry) {
    const wanted = readUsePantry(usePantry) ?? pantrySetting() === 'always'
    if (!wanted || !pantryService) return null
    const row = requireRow(slug)
    const factor = servings / row.servings
    try {
      return inTransaction(db, () => {
        const used = []
        for (const line of store.listIngredients(Number(row.id))) {
          if (line.optional === 1 || line.food_id === null) continue
          const amount = line.quantity_max ?? line.quantity
          const quantity = amount === null ? null : amount * factor
          const change = pantryService.useStock({ foodId: Number(line.food_id), quantity, unit: quantity === null ? null : line.unit })
          if (change) used.push(change)
        }
        return { used }
      })
    } catch (error) {
      console.error(error)
      return { used: [], error: 'The pantry could not be updated.' }
    }
  }

  // Logs a cook, then takes from the pantry when asked or set to always.
  function cook(slug, input = {}) {
    const usePantry = readUsePantry(input.usePantry)
    const entry = cookLog.logCooked(slug, input)
    return { entry, pantry: takeFromPantry(slug, entry.servings, usePantry) }
  }

  return {
    ...cookLog,
    cook,
    readUsePantry,
    takeFromPantry,
    createRecipe,
    getRecipe,
    updateRecipe,
    deleteRecipe,
    getRecipeRef,
    getRecipeRefs,
    getIngredientLines,
    listPlanCandidates,
    // Merging foods (ingredients asks through app.js).
    reassignFood: (fromId, intoId) => store.reassignFood(fromId, intoId),
    countRecipesByFood: () => store.countRecipesByFood(),
    listRecipes,
    setImage,
    removeImage,
    storeImageFile,
    hasImageFile,
    listImageUrls,
    findDuplicates,
    exportRecipe,
    exportLibrary
  }
}
