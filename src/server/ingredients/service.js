import fs from 'node:fs'

import { createFoodRepository } from '../db/repositories/foods.js'
import { httpError } from '../shared/http.js'
import { foodCoreName, guessCategory, normalizeFoodName } from './food-names.js'

const CATEGORIES = JSON.parse(fs.readFileSync(new URL('../../shared/shopping-categories.json', import.meta.url), 'utf8'))
  .map((category) => category.key)
const MAX_NAME_LENGTH = 100

function toFood(row) {
  return {
    id: Number(row.id),
    name: row.name,
    category: row.category,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

function readName(value) {
  if (typeof value !== 'string') throw httpError('name must be text', 400)
  const name = normalizeFoodName(value)
  if (!name) throw httpError('name is required', 400)
  if (name.length > MAX_NAME_LENGTH) throw httpError(`name must be at most ${MAX_NAME_LENGTH} characters`, 400)
  return name
}

function readCategory(value) {
  if (!CATEGORIES.includes(value)) throw httpError(`category must be one of: ${CATEGORIES.join(', ')}`, 400)
  return value
}

export function createIngredientService(db) {
  const foods = createFoodRepository(db)

  function requireFood(id) {
    const row = Number.isSafeInteger(id) ? foods.getById(id) : null
    if (!row) throw httpError('Food not found', 404)
    return row
  }

  // "Onions", "onion", " ONION " and "diced onions" all return the same food.
  function findOrCreateFood(value) {
    const name = readName(typeof value === 'string' ? foodCoreName(value) : value)
    const existing = foods.findByName(name)
    if (existing) return toFood(existing)
    return toFood(foods.insert({ name, category: guessCategory(name) }))
  }

  function getFood(id) {
    const row = Number.isSafeInteger(id) ? foods.getById(id) : null
    return row ? toFood(row) : null
  }

  function listFoods({ q, category } = {}) {
    const query = typeof q === 'string' ? q.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH) : ''
    // "onions" also finds "onion".
    const terms = query ? [...new Set([query, normalizeFoodName(query)])] : []
    return foods.list({ terms, category: category ? readCategory(category) : undefined }).map(toFood)
  }

  function updateFood(id, changes) {
    const current = requireFood(id)
    const name = changes.name === undefined ? current.name : readName(changes.name)
    const category = changes.category === undefined ? current.category : readCategory(changes.category)
    const clash = foods.findByName(name)
    if (clash && Number(clash.id) !== id) throw httpError(`A food named "${clash.name}" already exists`, 409)
    return toFood(foods.update(id, { name, category }))
  }

  return { findOrCreateFood, getFood, listFoods, updateFood, categories: () => [...CATEGORIES] }
}
