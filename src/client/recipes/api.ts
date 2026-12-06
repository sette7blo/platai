import type { CookPantry } from '../shared/cook-pantry.js'
import { request } from '../shared/http.js'
import type { UnitSystem } from './units-table.js'

export interface RecipeSummary {
  id: number
  slug: string
  name: string
  description: string | null
  servings: number
  prepMinutes: number | null
  cookMinutes: number | null
  totalMinutes: number | null
  category: string
  cuisine: string | null
  tags: string[]
  image: string | null
  favourite: boolean
  rating: number | null
  calories: number | null
  caloriesEstimated: boolean
  archived: boolean
  lastCooked: string | null
  cookCount: number
  createdAt: string
  updatedAt: string
}

export interface IngredientLine {
  group: string | null
  quantity: number | null
  quantityMax: number | null
  unit: string | null
  foodId: number | null
  food: string | null
  foodPlural: string | null
  note: string | null
  optional: boolean
  original: string | null
}

export interface Step {
  group: string | null
  text: string
}

export interface Recipe extends RecipeSummary {
  yieldText: string | null
  ingredients: IngredientLine[]
  steps: Step[]
  sourceUrl: string | null
  sourceName: string | null
  notes: string | null
}

export interface RecipeList {
  recipes: RecipeSummary[]
  total: number
}

export function listRecipes(query: URLSearchParams): Promise<RecipeList> {
  const search = query.toString()
  return request(`/api/recipes${search ? `?${search}` : ''}`)
}

export async function getRecipe(slug: string): Promise<Recipe> {
  return (await request<{ recipe: Recipe }>(`/api/recipes/${encodeURIComponent(slug)}`)).recipe
}

export async function updateRecipe(slug: string, changes: Record<string, unknown>): Promise<Recipe> {
  return (await request<{ recipe: Recipe }>(`/api/recipes/${encodeURIComponent(slug)}`, { method: 'PATCH', body: changes })).recipe
}

export function deleteRecipe(slug: string): Promise<void> {
  return request(`/api/recipes/${encodeURIComponent(slug)}`, { method: 'DELETE' })
}

// The profile decides how amounts are shown; as written when it cannot be read.
export async function getUnitSystem(): Promise<UnitSystem> {
  try {
    const { profile } = await request<{ profile: { unitSystem: UnitSystem } }>('/api/profile')
    return profile.unitSystem === 'us' || profile.unitSystem === 'metric' ? profile.unitSystem : 'original'
  } catch {
    return 'original'
  }
}

// `image`: a picture Platai already stored (an import's) for the new recipe.
export async function createRecipe(recipe: Record<string, unknown>, image: string | null = null): Promise<Recipe> {
  return (await request<{ recipe: Recipe }>('/api/recipes', { method: 'POST', body: image ? { ...recipe, image } : recipe })).recipe
}

export async function uploadImage(slug: string, file: File): Promise<Recipe> {
  return (await request<{ recipe: Recipe }>(`/api/recipes/${encodeURIComponent(slug)}/image`, {
    method: 'POST', raw: file, headers: { 'Content-Type': file.type }
  })).recipe
}

export async function removeImage(slug: string): Promise<Recipe> {
  return (await request<{ recipe: Recipe }>(`/api/recipes/${encodeURIComponent(slug)}/image`, { method: 'DELETE' })).recipe
}

export interface CookedInput {
  date?: string
  servings?: number
  note?: string
  rating?: number
  usePantry?: boolean
}

export interface CookLogEntry {
  id: number
  date: string
  servings: number
  note: string | null
  rating: number | null
}

export function logCooked(slug: string, input: CookedInput): Promise<{ entry: CookLogEntry, pantry: CookPantry }> {
  return request(`/api/recipes/${encodeURIComponent(slug)}/cooked`, { method: 'POST', body: input })
}
