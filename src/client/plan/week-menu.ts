import { el, icon } from '../shared/dom.js'
import { ICONS } from '../shared/icons.js'
import { openSheet } from '../shared/sheet.js'

export interface WeekMenuActions {
  save: () => void
  apply: () => void
  clear: () => void
}

// The week's less frequent actions, behind the page's More button so the
// toolbar keeps to the week and the two ways of filling it.
export function openWeekMenu(title: string, actions: WeekMenuActions): void {
  const item = (iconPaths: readonly string[], label: string, hint: string, run: () => void, danger = false): HTMLElement => {
    const button = el('button', { type: 'button', class: `plan-menu-item${danger ? ' plan-menu-item--danger' : ''}` },
      icon(iconPaths, 20),
      el('span', { class: 'plan-menu-text' }, el('span', { class: 'plan-menu-label', text: label }), el('span', { class: 'plan-menu-hint', text: hint })))
    button.addEventListener('click', () => {
      sheet.close()
      run()
    })
    return button
  }
  const content = el('div', { class: 'plan-menu' },
    item(ICONS.download, 'Save as template', 'Keep this week to plan another week the same way', actions.save),
    item(ICONS.copy, 'Apply template', 'Fill this week from a saved template', actions.apply),
    item(ICONS.trash, 'Clear week', 'Remove every meal planned this week', actions.clear, true))
  const sheet = openSheet({ title, content })
}
