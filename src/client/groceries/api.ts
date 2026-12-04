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
