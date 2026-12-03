import { request } from '../shared/http.js'

export interface MealSlot {
  key: string
  label: string
  hidden: boolean
}

export interface Profile {
  displayName: string
  timeZone: string
  unitSystem: 'original' | 'metric' | 'us'
  weekStart: 'monday' | 'sunday'
  defaultServings: number
  mealSlots: MealSlot[]
  addCheckedGroceriesToPantry: boolean
  removeUsedFromPantry: 'ask' | 'always' | 'never'
}

export interface ApiKey {
  id: number
  name: string
  prefix: string
  scope: string
  createdAt: string
  lastUsedAt: string | null
}

export interface RestoreResult {
  restored: boolean
  safetyBackup: string
  mediaFiles: number
}

export async function getProfile(): Promise<Profile> {
  return (await request<{ profile: Profile }>('/api/profile')).profile
}

export async function updateProfile(changes: Partial<Profile>): Promise<Profile> {
  return (await request<{ profile: Profile }>('/api/profile', { method: 'PATCH', body: changes })).profile
}

export async function listApiKeys(): Promise<ApiKey[]> {
  return (await request<{ apiKeys: ApiKey[] }>('/api/api-keys')).apiKeys
}

export function createApiKey(name: string): Promise<{ key: string, apiKey: ApiKey }> {
  return request('/api/api-keys', { method: 'POST', body: { name } })
}

export function revokeApiKey(id: number): Promise<void> {
  return request(`/api/api-keys/${id}`, { method: 'DELETE' })
}

export async function getVersion(): Promise<string> {
  return (await request<{ version: string }>('/api/version')).version
}

export const BACKUP_URL = '/api/backup'

export function restoreBackup(file: File): Promise<RestoreResult> {
  return request('/api/backup/restore', {
    method: 'POST',
    raw: file,
    headers: { 'Content-Type': 'application/vnd.platai.backup', 'X-Platai-Restore-Confirm': 'replace' }
  })
}

export interface Food {
  id: number
  name: string
  category: string
  recipes: number
}

export async function listFoods(q = ''): Promise<Food[]> {
  const query = q ? `?q=${encodeURIComponent(q)}` : ''
  return (await request<{ foods: Food[] }>(`/api/foods${query}`)).foods
}

export async function updateFood(id: number, changes: { name?: string, category?: string }): Promise<Food> {
  return (await request<{ food: Food }>(`/api/foods/${id}`, { method: 'PATCH', body: changes })).food
}

// Moves every recipe line, pantry item and grocery line to `into`.
export async function mergeFood(id: number, into: number): Promise<Food> {
  return (await request<{ food: Food }>(`/api/foods/${id}/merge`, { method: 'POST', body: { into } })).food
}
