import type { CookPantry } from '../shared/cook-pantry.js'
import { request } from '../shared/http.js'

export interface PlanRecipe {
  slug: string
  name: string
  image: string | null
  totalMinutes: number | null
  servings: number
  archived: boolean
}

export interface PlanEntry {
  id: number
  date: string
  slot: string
  position: number
  servings: number | null
  note: string | null
  recipe: PlanRecipe | null
  cooked: boolean
}

export interface MealSlot {
  key: string
  label: string
  hidden: boolean
}

export interface PlanProfile {
  timeZone: string
  weekStart: 'monday' | 'sunday'
  defaultServings: number
  mealSlots: MealSlot[]
}

export interface PlanRange {
  from: string
  to: string
  entries: PlanEntry[]
}

export interface TodayPlan {
  date: string
  entries: PlanEntry[]
  next: { date: string, entries: PlanEntry[] } | null
}

export interface TemplateSummary {
  id: number
  name: string
  entryCount: number
}

export interface SkippedEntry {
  date: string
  slot: string
  recipe: string | null
  note: string | null
  reason: 'archived' | 'slot'
}

export interface RecipeChoice {
  slug: string
  name: string
  image: string | null
  servings: number
}

export interface NewEntry {
  date: string
  slot: string
  recipe?: string
  servings?: number
  note?: string
}

export interface SuggestionChoice {
  recipe: PlanRecipe
  reasons: string[]
}

export interface Suggestion extends SuggestionChoice {
  date: string
  slot: string
  servings: number
  alternatives: SuggestionChoice[]
}

export interface Suggestions {
  from: string
  to: string
  slots: string[]
  entries: Suggestion[]
  unfilled: Array<{ date: string, slot: string }>
}

export function suggestMeals(from: string, to: string, slots: string[] | undefined, seed: number): Promise<Suggestions> {
  return request<Suggestions>('/api/plan/suggest', { method: 'POST', body: { from, to, slots, seed } })
}

export async function addEntries(entries: NewEntry[]): Promise<PlanEntry[]> {
  return (await request<{ entries: PlanEntry[] }>('/api/plan/batch', { method: 'POST', body: { entries } })).entries
}

export async function getPlanProfile(): Promise<PlanProfile> {
  return (await request<{ profile: PlanProfile }>('/api/profile')).profile
}

export function listPlan(from: string, to: string): Promise<PlanRange> {
  return request(`/api/plan?from=${from}&to=${to}`)
}

export function getToday(): Promise<TodayPlan> {
  return request('/api/today')
}

export async function createEntry(entry: NewEntry): Promise<PlanEntry> {
  return (await request<{ entry: PlanEntry }>('/api/plan', { method: 'POST', body: entry })).entry
}

export async function updateEntry(id: number, changes: Partial<NewEntry>): Promise<PlanEntry> {
  return (await request<{ entry: PlanEntry }>(`/api/plan/${id}`, { method: 'PATCH', body: changes })).entry
}

export async function copyEntry(id: number, place: { date: string, slot: string }): Promise<PlanEntry> {
  return (await request<{ entry: PlanEntry }>(`/api/plan/${id}/copy`, { method: 'POST', body: place })).entry
}

export function deleteEntry(id: number): Promise<void> {
  return request(`/api/plan/${id}`, { method: 'DELETE' })
}

export function markCooked(id: number, usePantry: boolean): Promise<{ entry: PlanEntry, pantry: CookPantry }> {
  return request(`/api/plan/${id}/cooked`, { method: 'POST', body: { usePantry } })
}

export function clearRange(from: string, to: string): Promise<{ removed: number }> {
  return request('/api/plan/clear', { method: 'POST', body: { from, to } })
}

export async function listTemplates(): Promise<TemplateSummary[]> {
  return (await request<{ templates: TemplateSummary[] }>('/api/plan/templates')).templates
}

export function saveTemplate(name: string, from: string): Promise<{ template: TemplateSummary }> {
  return request('/api/plan/templates', { method: 'POST', body: { name, from } })
}

export function applyTemplate(id: number, from: string, replace: boolean): Promise<{ added: number, skipped: SkippedEntry[] }> {
  return request(`/api/plan/templates/${id}/apply`, { method: 'POST', body: { from, replace } })
}

export async function searchRecipes(q: string): Promise<RecipeChoice[]> {
  const query = new URLSearchParams({ limit: '20', sort: q ? 'name' : 'recent' })
  if (q) query.set('q', q)
  return (await request<{ recipes: RecipeChoice[] }>(`/api/recipes?${query}`)).recipes
}
