import type { InboxItem } from '../inbox/api.js'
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

export async function suggestIdeas(): Promise<ChefIdea[]> {
  return (await request<{ ideas: ChefIdea[] }>('/api/chef/ideas', { method: 'POST', body: {} })).ideas
}

export function changeRecipe(recipe: RecipeRef, change: string, useKitchen: boolean): Promise<{ recipe: ChefRecipe, changes: string[] }> {
  return request('/api/chef/change', { method: 'POST', body: { recipe, change, useKitchen } })
}

export async function makePicture(recipe: RecipeRef): Promise<string> {
  return (await request<{ image: string }>('/api/chef/picture', { method: 'POST', body: { recipe } })).image
}

export async function saveRecipe(recipe: ChefRecipe, image: string | null): Promise<InboxItem> {
  return (await request<{ item: InboxItem }>('/api/chef/save', { method: 'POST', body: { recipe, image } })).item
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
