import type { ImportDraft } from './api.js'

const STORE = 'platai-import'

// The import being finished in the editor, kept for the tab so a reload
// does not lose it. It goes when the recipe is saved. Without storage the
// page still has it in memory.
let memory: ImportDraft | null = null

export function holdImport(item: ImportDraft): void {
  memory = item
  try {
    sessionStorage.setItem(STORE, JSON.stringify(item))
  } catch {
    // Storage full or blocked.
  }
}

export function heldImport(): ImportDraft | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(STORE) ?? 'null') as ImportDraft | null
    return value && value.draft && typeof value.draft === 'object' ? value : memory
  } catch {
    return memory
  }
}

export function dropImport(): void {
  memory = null
  try {
    sessionStorage.removeItem(STORE)
  } catch {
    // Storage blocked.
  }
}
