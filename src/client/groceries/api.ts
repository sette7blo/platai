import { request } from '../shared/http.js'

export interface GrocerySource {
  entryId: number
  recipeId: number
  date: string
}

export interface GroceryLine {
  id: number
  foodId: number | null
  food: string | null
  category: string
  quantity: number | null
  unit: string | null
  display: string
  text: string
  checked: boolean
  manual: boolean
  sources: GrocerySource[]
  // Assumed to be in the pantry: checked here means "have it".
  pantry: boolean
  // What the pantry has of a line it covers in part, as display text.
  pantryHas: string | null
}

export interface GroceryRange {
  from: string
  to: string
  generatedAt: string
}

export interface GroceryList {
  lines: GroceryLine[]
  range: GroceryRange | null
}

export function getGroceries(): Promise<GroceryList> {
  return request('/api/groceries')
}

export function generateGroceries(from: string, to: string): Promise<GroceryList> {
  return request('/api/groceries/generate', { method: 'POST', body: { from, to } })
}

export async function addGroceryLine(text: string): Promise<GroceryLine> {
  return (await request<{ line: GroceryLine }>('/api/groceries', { method: 'POST', body: { text } })).line
}

export async function updateGroceryLine(id: number, changes: { checked?: boolean, text?: string }): Promise<GroceryLine> {
  return (await request<{ line: GroceryLine }>(`/api/groceries/${id}`, { method: 'PATCH', body: changes })).line
}

// "Need it": the pantry item goes and its lines are to buy.
export function needGroceryLine(id: number): Promise<GroceryList> {
  return request(`/api/groceries/${id}/need`, { method: 'POST', body: {} })
}

export function confirmPantry(): Promise<{ confirmed: number }> {
  return request('/api/groceries/confirm-pantry', { method: 'POST', body: {} })
}

export function deleteGroceryLine(id: number): Promise<void> {
  return request(`/api/groceries/${id}`, { method: 'DELETE' })
}

export function clearGroceries(): Promise<{ removed: number }> {
  return request('/api/groceries/clear', { method: 'POST', body: {} })
}

export function clearCheckedGroceries(): Promise<{ removed: number }> {
  return request('/api/groceries/clear-checked', { method: 'POST', body: {} })
}

export async function exportGroceries(): Promise<string> {
  let response: Response
  try {
    response = await fetch('/api/groceries/export.txt')
  } catch {
    throw new Error('Platai could not be reached. Check the connection and try again.')
  }
  if (!response.ok) throw new Error(`The list could not be exported (${response.status}).`)
  return response.text()
}
