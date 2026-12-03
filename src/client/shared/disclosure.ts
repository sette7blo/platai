import { el, icon } from './dom.js'
import { ICONS, type IconName } from './icons.js'

export interface Disclosure {
  element: HTMLDetailsElement
  body: HTMLElement
  setSummary: (text: string) => void
}

// A settings-style row: icon tile, title, one-line summary; opens in place.
export function disclosure(name: IconName, title: string, summary: string, options: { open?: boolean } = {}): Disclosure {
  const small = el('small', { text: summary })
  const body = el('div', { class: 'disclosure-body' })
  const element = el('details', { class: 'disclosure', open: options.open ?? false },
    el('summary', {},
      el('span', { class: 'disclosure-icon', 'aria-hidden': 'true' }, icon(ICONS[name], 18)),
      el('span', { class: 'disclosure-copy' }, el('strong', { text: title }), small),
      el('span', { class: 'disclosure-chevron', 'aria-hidden': 'true' }, icon(ICONS.chevronDown, 18))),
    body)
  return { element, body, setSummary: (text) => { small.textContent = text } }
}
