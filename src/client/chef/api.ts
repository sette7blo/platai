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
  recipeIngredient?: string[]
  recipeInstructions?: unknown[]
  [field: string]: unknown
}

export interface ChefAnswer {
  reply: string
  recipe: ChefRecipe | null
}

export function askChef(messages: ChefMessage[], useKitchen: boolean, recipe: string | null): Promise<ChefAnswer> {
  return request('/api/chef', { method: 'POST', body: { messages, useKitchen, recipe } })
}
