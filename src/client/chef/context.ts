import type { Capabilities } from '../app/capabilities.js'
import { el, icon } from '../shared/dom.js'
import { ApiError } from '../shared/http.js'
import { ICONS } from '../shared/icons.js'
import type { ChefRecipe } from './api.js'

// One chat turn as kept in the browser: a chef turn may carry a recipe, and
// the inbox item it was saved as.
export interface Turn {
  role: 'user' | 'assistant'
  content: string
  recipe?: ChefRecipe | null
  savedId?: number
}

// A view inside the Chef sheet.
export interface ChefScreen {
  title: string
  body: HTMLElement
  footer?: HTMLElement
}

// What every view gets from the sheet.
export interface Chef {
  capabilities: Capabilities
  recipePage: { slug: string, name: string } | null
  useKitchen(): boolean
  setKitchen(on: boolean): void
  show(screen: ChefScreen): void
  back(): void
  openChat(seed?: Turn[]): void
  navigate(url: string): void
}

export const errorText = (problem: unknown, fallback: string): string => problem instanceof ApiError ? problem.message : fallback

export function avatar(size: number, extra = ''): HTMLElement {
  return el('span', { class: `chef-avatar${extra}` }, icon(ICONS.chef, size))
}

// The three bouncing dots and a line saying what Chef is doing.
export function working(text: string): HTMLElement {
  return el('div', { class: 'chef-working', role: 'status' },
    avatar(18),
    el('span', { class: 'chef-thinking', 'aria-hidden': 'true' }, el('span'), el('span'), el('span')),
    el('span', { text }))
}

export function errorMessage(text: string): HTMLElement {
  return el('p', { class: 'message message--error', text })
}

// Plain text in paragraphs; never parsed as HTML.
export function plainText(content: string): HTMLElement {
  return el('div', { class: 'chef-text' }, ...content.split(/\n{2,}/).map((part) => el('p', { text: part })))
}
