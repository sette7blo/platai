// The recipe editor's state, kept as the text the user typed, and its
// conversion to and from the API. Pure: no DOM, so it is tested directly.
import type { IngredientLine, Recipe } from './api.js'
import { formatFraction } from './quantity-format.js'

export interface EditableLine {
  group: string | null
  amount: string
  unit: string
  food: string
  note: string
  optional: boolean
  original: string | null
  // The food's plural as the server gave it ("garlic cloves"); cleared
  // when the food is edited.
  foodPlural?: string | null
}

export interface EditableStep {
  group: string | null
  text: string
}

export interface Draft {
  name: string
  description: string
  servings: string
  yieldText: string
  prepMinutes: string
  cookMinutes: string
  totalMinutes: string
  calories: string
  caloriesEstimated: boolean
  category: string
  cuisine: string
  tags: string
  rating: string
  favourite: boolean
  sourceUrl: string
  sourceName: string
  notes: string
  ingredients: EditableLine[]
  steps: EditableStep[]
}

export interface ParsedLine {
  quantity: number | null
  quantityMax: number | null
  unit: string | null
  food: string | null
  note: string | null
  optional: boolean
  original: string
}

// Field name (as the server names it) -> message.
export type Problems = Record<string, string>

const EXACT = [2, 3, 4, 8]

// Amounts are edited as text: "1 1/2", "0.5", "2-3".
export function amountText(quantity: number | null, quantityMax: number | null): string {
  if (quantity === null) return ''
  const one = (value: number): string => {
    const exact = EXACT.some((denominator) => Math.abs(value * denominator - Math.round(value * denominator)) < 1e-6)
    return exact ? formatFraction(value) : String(Number(value.toFixed(3)))
  }
  return quantityMax === null ? one(quantity) : `${one(quantity)}-${one(quantityMax)}`
}

function parseNumber(text: string): number | null {
  const value = text.trim().replace(',', '.')
  let match = /^(\d+)\s+(\d+)\/(\d+)$/.exec(value)
  if (match) return Number(match[3]) ? Number(match[1]) + Number(match[2]) / Number(match[3]) : null
  match = /^(\d+)\/(\d+)$/.exec(value)
  if (match) return Number(match[2]) ? Number(match[1]) / Number(match[2]) : null
  return /^\d*\.?\d+$/.test(value) ? Number(value) : null
}

export function parseAmount(text: string): { quantity: number | null, quantityMax: number | null } | null {
  const value = text.trim()
  if (!value) return { quantity: null, quantityMax: null }
  const parts = value.split(/\s*(?:-|–|to)\s*/)
  if (parts.length > 2) return null
  const quantity = parseNumber(parts[0])
  const quantityMax = parts.length === 2 ? parseNumber(parts[1]) : null
  if (quantity === null || (parts.length === 2 && (quantityMax === null || quantityMax <= quantity))) return null
  return { quantity, quantityMax }
}

export function lineFromIngredient(line: IngredientLine | ParsedLine, group: string | null): EditableLine {
  return {
    group,
    amount: amountText(line.quantity, line.quantityMax),
    unit: line.unit ?? '',
    food: line.food ?? '',
    note: line.note ?? '',
    optional: line.optional,
    original: line.original ?? null,
    foodPlural: 'foodPlural' in line ? line.foodPlural : null
  }
}

// Pasted lines, as the parse API returned them. A line like "For the sauce:"
// starts a group, the same rule the server applies to text lines.
export function linesFromParsed(parsed: ParsedLine[], group: string | null): EditableLine[] {
  const lines: EditableLine[] = []
  let current = group
  for (const line of parsed) {
    if (!line.food && line.quantity === null && /:\s*$/.test(line.original)) {
      current = line.note
      continue
    }
    lines.push(lineFromIngredient(line, current))
  }
  return lines
}

// A line with no food is kept as a note, but is probably a parsing miss.
export function isUnresolved(line: EditableLine): boolean {
  return !line.food.trim() && (line.amount.trim() !== '' || line.unit !== '' || !line.note.trim())
}

export function emptyDraft(): Draft {
  return {
    name: '', description: '', servings: '4', yieldText: '', prepMinutes: '', cookMinutes: '', totalMinutes: '',
    calories: '', caloriesEstimated: false, category: 'main', cuisine: '', tags: '', rating: '', favourite: false, sourceUrl: '', sourceName: '', notes: '',
    ingredients: [], steps: []
  }
}

const text = (value: string | number | null): string => (value === null ? '' : String(value))

export function draftFromRecipe(recipe: Recipe): Draft {
  // A stored total equal to prep + cook was derived, so it is left empty.
  const derived = recipe.prepMinutes !== null && recipe.cookMinutes !== null && recipe.totalMinutes === recipe.prepMinutes + recipe.cookMinutes
  return {
    name: recipe.name,
    description: text(recipe.description),
    servings: String(Number(recipe.servings.toFixed(2))),
    yieldText: text(recipe.yieldText),
    prepMinutes: text(recipe.prepMinutes),
    cookMinutes: text(recipe.cookMinutes),
    totalMinutes: derived ? '' : text(recipe.totalMinutes),
    calories: text(recipe.calories ?? null),
    caloriesEstimated: Boolean(recipe.calories && recipe.caloriesEstimated),
    category: recipe.category,
    cuisine: text(recipe.cuisine),
    tags: recipe.tags.join(', '),
    rating: text(recipe.rating),
    favourite: recipe.favourite,
    sourceUrl: text(recipe.sourceUrl),
    sourceName: text(recipe.sourceName),
    notes: text(recipe.notes),
    ingredients: recipe.ingredients.map((line) => lineFromIngredient(line, line.group)),
    steps: recipe.steps.map((step) => ({ group: step.group, text: step.text }))
  }
}

// An import draft has the shape of a recipe input, with fields possibly left
// out; missing fields take the defaults of a new recipe.
export function draftFromImport(input: Record<string, unknown>): Draft {
  const base: Recipe = {
    id: 0, slug: '', name: '', description: null, servings: 4, prepMinutes: null, cookMinutes: null, totalMinutes: null,
    calories: null, caloriesEstimated: false,
    category: 'other', cuisine: null, tags: [], image: null, favourite: false, rating: null, archived: false, lastCooked: null, cookCount: 0,
    createdAt: '', updatedAt: '', yieldText: null, ingredients: [], steps: [], sourceUrl: null, sourceName: null, notes: null
  }
  const recipe = { ...base, ...input } as Recipe
  const ingredients = (Array.isArray(input.ingredients) ? input.ingredients : []) as Array<Partial<IngredientLine>>
  recipe.ingredients = ingredients.map((line) => ({
    group: line.group ?? null, quantity: line.quantity ?? null, quantityMax: line.quantityMax ?? null, unit: line.unit ?? null,
    foodId: null, food: line.food ?? null, foodPlural: null, note: line.note ?? null, optional: Boolean(line.optional), original: line.original ?? null
  }))
  recipe.steps = (Array.isArray(input.steps) ? input.steps : []).map((step: unknown) =>
    typeof step === 'string' ? { group: null, text: step } : { group: (step as EditableStep).group ?? null, text: String((step as EditableStep).text ?? '') })
  if (!Array.isArray(recipe.tags)) recipe.tags = []
  return draftFromRecipe(recipe)
}

// Whole kcal per serving; an estimate stays marked until the number changes.
function caloriesPayload(draft: Draft, problems: Problems): { calories: number | null, caloriesEstimated: boolean } {
  if (!draft.calories.trim()) return { calories: null, caloriesEstimated: false }
  const number = Number(draft.calories)
  if (!Number.isInteger(number) || number < 1 || number > 5000) {
    problems.calories = 'Enter whole kcal per serving, from 1 to 5000.'
    return { calories: null, caloriesEstimated: false }
  }
  return { calories: number, caloriesEstimated: draft.caloriesEstimated }
}

function minutes(value: string, field: string, problems: Problems): number | null {
  if (!value.trim()) return null
  const number = Number(value)
  if (!Number.isInteger(number) || number < 0 || number > 10000) {
    problems[field] = 'Enter whole minutes, from 0 to 10000.'
    return null
  }
  return number
}

const optional = (value: string): string | null => value.trim() || null

// The API body for the draft, or the problems found before sending it.
export function draftToPayload(draft: Draft): { payload: Record<string, unknown>, problems: Problems } {
  const problems: Problems = {}
  if (!draft.name.trim()) problems.name = 'Give the recipe a name.'
  const servings = Number(draft.servings.replace(',', '.'))
  if (!(servings > 0 && servings <= 1000)) problems.servings = 'Servings must be a number above 0.'
  const rating = draft.rating ? Number(draft.rating) : null

  const ingredients = draft.ingredients.flatMap((line, index) => {
      if (!(line.amount.trim() || line.unit || line.food.trim() || line.note.trim())) return []
      const amount = parseAmount(line.amount)
      if (!amount) problems.ingredients ??= `Line ${index + 1}: the amount "${line.amount}" is not a number or a range like 2-3.`
      return [{
        group: optional(line.group ?? ''),
        quantity: amount?.quantity ?? null,
        quantityMax: amount?.quantityMax ?? null,
        unit: optional(line.unit),
        food: optional(line.food),
        note: optional(line.note),
        optional: line.optional,
        original: line.original
      }]
    })

  const payload: Record<string, unknown> = {
    name: draft.name.trim(),
    description: optional(draft.description),
    servings,
    yieldText: optional(draft.yieldText),
    prepMinutes: minutes(draft.prepMinutes, 'prepMinutes', problems),
    cookMinutes: minutes(draft.cookMinutes, 'cookMinutes', problems),
    totalMinutes: minutes(draft.totalMinutes, 'totalMinutes', problems),
    ...caloriesPayload(draft, problems),
    category: draft.category,
    cuisine: optional(draft.cuisine),
    tags: draft.tags.split(',').map((tag) => tag.trim()).filter(Boolean),
    rating,
    favourite: draft.favourite,
    sourceUrl: optional(draft.sourceUrl),
    sourceName: optional(draft.sourceName),
    notes: optional(draft.notes),
    ingredients,
    steps: draft.steps
      .filter((step) => step.text.trim())
      .map((step) => ({ group: optional(step.group ?? ''), text: step.text.trim() }))
  }
  return { payload, problems }
}
