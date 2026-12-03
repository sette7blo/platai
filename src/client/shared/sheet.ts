import { el, icon } from './dom.js'
import { ICONS } from './icons.js'

export interface SheetOptions {
  title: string
  content: HTMLElement
  footer?: HTMLElement[]
  onClose?: () => void
}

// A bottom sheet on phones and a centred dialog on wide screens. It removes
// itself once closed.
export function openSheet(options: SheetOptions): HTMLDialogElement {
  const close = el('button', { type: 'button', class: 'icon-button', 'aria-label': 'Close' }, icon(ICONS.close, 18))
  const dialog = el('dialog', { class: 'sheet', 'aria-label': options.title },
    el('header', { class: 'sheet-heading' }, el('h2', { text: options.title }), close),
    el('div', { class: 'sheet-content' }, options.content),
    options.footer?.length ? el('footer', { class: 'sheet-footer' }, ...options.footer) : null)
  close.addEventListener('click', () => dialog.close())
  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return
    const rect = dialog.getBoundingClientRect()
    const outside = event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom
    if (outside) dialog.close()
  })
  dialog.addEventListener('close', () => {
    options.onClose?.()
    const running = dialog.getAnimations?.() ?? []
    if (running.length) void Promise.allSettled(running.map((animation) => animation.finished)).then(() => dialog.remove())
    else dialog.remove()
  })
  document.body.append(dialog)
  dialog.showModal()
  return dialog
}

// A row of choices where one is on, as in a filter.
export function choiceGroup(legend: string, choices: Array<[string, string]>, value: string, onChange: (value: string) => void): HTMLElement {
  const row = el('div', { class: 'choice-row' })
  const render = (current: string): void => {
    row.replaceChildren(...choices.map(([key, label]) => {
      const chip = el('button', { type: 'button', class: 'chip', 'aria-pressed': String(key === current), text: label })
      chip.addEventListener('click', () => {
        render(key)
        onChange(key)
      })
      return chip
    }))
  }
  render(value)
  return el('fieldset', { class: 'choice-group' }, el('legend', { text: legend }), row)
}
