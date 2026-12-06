import { request, type RequestOptions } from '../shared/http.js'

// A link, text or photo read into a draft, to finish in the recipe editor.
// Nothing is stored yet but its picture.
export interface ImportDraft {
  sourceType: 'url' | 'text' | 'photo' | string
  sourceUrl: string | null
  draft: Record<string, unknown> & { name?: string }
  warnings: string[]
  image: string | null
}

export interface AddedRecipe {
  slug: string
  name: string
  warnings: string[]
}

// What a JSON import added, and what it could not.
export interface JsonImport {
  recipes: AddedRecipe[]
  skipped: Array<{ name: string, error: string }>
}

const read = async (path: string, options: RequestOptions): Promise<ImportDraft> =>
  (await request<{ import: ImportDraft }>(path, options)).import

export function importUrl(url: string): Promise<ImportDraft> {
  return read('/api/imports/url', { method: 'POST', body: { url } })
}

export function importText(text: string): Promise<ImportDraft> {
  return read('/api/imports/text', { method: 'POST', body: { text } })
}

export function importPhoto(photo: Blob): Promise<ImportDraft> {
  return read('/api/imports/photo', { method: 'POST', raw: photo, headers: { 'Content-Type': photo.type || 'application/octet-stream' } })
}

export function importJson(json: string): Promise<JsonImport> {
  return request<JsonImport>('/api/imports/json', { method: 'POST', body: { json } })
}
