import { request } from './http.js'

// What a cook took from the pantry (ADR 005); null when the pantry was not used.
export interface PantryChange {
  food: string
  used: { quantity: number, unit: string | null }
  left: { quantity: number, unit: string | null } | null
}

export type CookPantry = { used: PantryChange[], error?: string } | null

export type PantrySetting = 'ask' | 'always' | 'never'

export async function getPantrySetting(): Promise<PantrySetting> {
  try {
    const { profile } = await request<{ profile: { removeUsedFromPantry?: string } }>('/api/profile')
    const value = profile.removeUsedFromPantry
    return value === 'always' || value === 'never' ? value : 'ask'
  } catch {
    return 'ask'
  }
}

// For a one-tap Cooked: the setting answers, or the user does when it is "ask".
export function askUsePantry(setting: PantrySetting, confirm: (question: string) => boolean = (question) => window.confirm(question)): boolean {
  if (setting === 'always') return true
  if (setting === 'never') return false
  return confirm('Take the amounts used from the pantry?')
}

const amount = (value: { quantity: number, unit: string | null }): string =>
  `${Number(value.quantity.toFixed(2))}${value.unit ? ` ${value.unit}` : ''}`

export function pantryText(pantry: CookPantry): string {
  if (!pantry) return ''
  if (pantry.error) return pantry.error
  if (!pantry.used.length) return 'Nothing to take from the pantry.'
  const parts = pantry.used.map((change) => `${change.food} ${amount(change.used)}${change.left ? '' : ' (used up)'}`)
  return `Taken from the pantry: ${parts.join(', ')}.`
}
