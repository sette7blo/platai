import { request } from '../shared/http.js'

export interface ChefMessage {
  role: 'user' | 'assistant'
  content: string
}

export interface ChefRecipe {
  name: string
  description?: string
  recipeYield?: string
  totalTime?: string
  recipeCategory?: string
  recipeIngredient?: string[]
  recipeInstructions?: unknown[]
  [field: string]: unknown
}

export interface ChefAnswer {
  reply: string
  recipe: ChefRecipe | null
}

export interface CreateRequest {
  idea: string
  servings?: number
  maxMinutes?: number
  method?: 'slow-cooker' | 'make-ahead'
  pantry?: 'only' | 'mostly' | 'any'
  avoid?: string
  useKitchen: boolean
  exclude?: string[]
}

export interface ChefIdea {
  name: string
  why: string
  missing: string[]
  library: boolean
  slug: string | null
}

// A library recipe by slug, or one Chef wrote.
export type RecipeRef = string | ChefRecipe

export function askChef(messages: ChefMessage[], useKitchen: boolean, recipe: string | null): Promise<ChefAnswer> {
  return request('/api/chef', { method: 'POST', body: { messages, useKitchen, recipe } })
}

export function createRecipe(input: CreateRequest): Promise<{ recipe: ChefRecipe, note: string }> {
  return request('/api/chef/create', { method: 'POST', body: input })
}

export interface PlanRequest {
  days: string[]
  slots: string[]
  usePantry: boolean
  quickWeeknights: boolean
  tryNew: boolean
  notes?: string
}

// A planned meal: a library recipe, a new dish to write, leftovers, or a
// meal not planned yet.
export interface PlannedMeal {
  date: string
  slot: string
  kind: 'recipe' | 'new' | 'leftovers' | 'open'
  name: string
  why: string
  slug: string | null
  totalMinutes: number | null
}

export interface MealPlanAnswer {
  meals: PlannedMeal[]
  // Meals Chef left empty.
  open: Array<{ date: string, slot: string }>
  note: string
  servings: number
  skipped: number
}

export function planMeals(input: PlanRequest): Promise<MealPlanAnswer> {
  return request('/api/chef/plan', { method: 'POST', body: input })
}

// Another meal for one day, different from the rest of the plan.
export async function swapMeal(input: PlanRequest, meal: PlannedMeal, plan: PlannedMeal[]): Promise<PlannedMeal> {
  const keep = plan.filter((item) => item.kind !== 'open').map(({ date, slot, name }) => ({ date, slot, name }))
  return (await request<{ meal: PlannedMeal }>('/api/chef/plan', { method: 'POST', body: { ...input, swap: { date: meal.date, slot: meal.slot }, keep } })).meal
}

export async function suggestIdeas(): Promise<ChefIdea[]> {
  return (await request<{ ideas: ChefIdea[] }>('/api/chef/ideas', { method: 'POST', body: {} })).ideas
}

export function changeRecipe(recipe: RecipeRef, change: string, useKitchen: boolean): Promise<{ recipe: ChefRecipe, changes: string[] }> {
  return request('/api/chef/change', { method: 'POST', body: { recipe, change, useKitchen } })
}

export async function makePicture(recipe: RecipeRef): Promise<string> {
  return (await request<{ image: string }>('/api/chef/picture', { method: 'POST', body: { recipe } })).image
}

// kcal per serving, estimated; nothing is saved.
export async function estimateCalories(recipe: RecipeRef): Promise<number> {
  return (await request<{ calories: number }>('/api/chef/calories', { method: 'POST', body: { recipe } })).calories
}

// A recipe Chef wrote, added to the library.
export interface SavedRecipe {
  slug: string
  name: string
  totalMinutes: number | null
}

export async function saveRecipe(recipe: ChefRecipe, image: string | null): Promise<SavedRecipe> {
  return (await request<{ recipe: SavedRecipe }>('/api/chef/save', { method: 'POST', body: { recipe, image } })).recipe
}

// Ingredient and step lines, as text: for the chat and for showing.
export function stepLines(recipe: ChefRecipe): string[] {
  return (Array.isArray(recipe.recipeInstructions) ? recipe.recipeInstructions : [])
    .map((step) => typeof step === 'string' ? step : (step as { text?: unknown })?.text)
    .filter((text): text is string => typeof text === 'string' && text.trim() !== '')
}

export function recipeAsText(recipe: ChefRecipe): string {
  return [
    `Recipe: ${recipe.name}${recipe.recipeYield ? ` (${recipe.recipeYield})` : ''}`,
    'Ingredients:', ...(recipe.recipeIngredient ?? []).map((line) => `- ${line}`),
    'Steps:', ...stepLines(recipe).map((step, index) => `${index + 1}. ${step}`)
  ].join('\n')
}
