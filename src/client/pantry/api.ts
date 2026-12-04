import { request } from '../shared/http.js'

export interface PantryItem {
  id: number
  foodId: number
  food: string
  category: string
  quantity: number | null
  unit: string | null
  note: string | null
  staple: boolean
  updatedAt: string
}

export interface PantryChanges {
  quantity?: number | null
  unit?: string | null
  note?: string | null
  staple?: boolean
}

export async function listPantry(): Promise<PantryItem[]> {
  return (await request<{ items: PantryItem[] }>('/api/pantry')).items
}

// A line like "2 kg flour"; a food already there is added to.
export async function addPantryText(text: string): Promise<PantryItem> {
  return (await request<{ item: PantryItem }>('/api/pantry', { method: 'POST', body: { text } })).item
}

export async function updatePantryItem(id: number, changes: PantryChanges): Promise<PantryItem> {
  return (await request<{ item: PantryItem }>(`/api/pantry/${id}`, { method: 'PATCH', body: changes })).item
}

export function deletePantryItem(id: number): Promise<void> {
  return request(`/api/pantry/${id}`, { method: 'DELETE' })
}

export function removePantryItems(ids: number[]): Promise<{ removed: number }> {
  return request('/api/pantry/remove', { method: 'POST', body: { ids } })
}

export function clearPantry(keepStaples: boolean): Promise<{ removed: number }> {
  return request('/api/pantry/clear', { method: 'POST', body: { keepStaples } })
}
