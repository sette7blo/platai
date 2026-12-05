import { request } from '../shared/http.js'

export interface InboxItem {
  id: number
  sourceType: 'url' | 'json' | 'text' | 'photo' | string
  sourceUrl: string | null
  status: 'pending' | 'discarded'
  draft: Record<string, unknown> & { name?: string }
  warnings: string[]
  image: string | null
  createdAt: string
}

export async function listInbox(): Promise<InboxItem[]> {
  return (await request<{ items: InboxItem[] }>('/api/inbox')).items
}

export async function getInboxItem(id: number): Promise<InboxItem> {
  return (await request<{ item: InboxItem }>(`/api/inbox/${id}`)).item
}

export async function saveDraft(id: number, draft: Record<string, unknown>): Promise<InboxItem> {
  return (await request<{ item: InboxItem }>(`/api/inbox/${id}`, { method: 'PATCH', body: { draft } })).item
}

// A picture Platai stored, or null to import without one.
export async function setItemImage(id: number, image: string | null): Promise<InboxItem> {
  return (await request<{ item: InboxItem }>(`/api/inbox/${id}`, { method: 'PATCH', body: { image } })).item
}

export async function approveItem(id: number): Promise<{ slug: string, name: string, totalMinutes: number | null }> {
  return (await request<{ recipe: { slug: string, name: string, totalMinutes: number | null } }>(`/api/inbox/${id}/approve`, { method: 'POST' })).recipe
}

export function discardItem(id: number): Promise<void> {
  return request(`/api/inbox/${id}`, { method: 'DELETE' })
}

export async function importUrl(url: string): Promise<InboxItem[]> {
  return (await request<{ items: InboxItem[] }>('/api/imports/url', { method: 'POST', body: { url } })).items
}

export async function importJson(json: string): Promise<InboxItem[]> {
  return (await request<{ items: InboxItem[] }>('/api/imports/json', { method: 'POST', body: { json } })).items
}

export async function importText(text: string): Promise<InboxItem[]> {
  return (await request<{ items: InboxItem[] }>('/api/imports/text', { method: 'POST', body: { text } })).items
}

export async function importPhoto(photo: Blob): Promise<InboxItem[]> {
  return (await request<{ items: InboxItem[] }>('/api/imports/photo', { method: 'POST', raw: photo, headers: { 'Content-Type': photo.type || 'application/octet-stream' } })).items
}

export async function countPending(): Promise<number> {
  return (await listInbox()).length
}
