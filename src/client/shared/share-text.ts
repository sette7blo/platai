import { el } from './dom.js'
import { openSheet } from './sheet.js'

export type TextShareResult = 'shared' | 'copied' | 'shown' | 'cancelled'

// The share menu first, then the clipboard; where neither is available
// (plain HTTP), the text is shown selected in a sheet, ready to copy.
export async function shareText(title: string, text: string): Promise<TextShareResult> {
  if (navigator.share) {
    try {
      await navigator.share({ title, text })
      return 'shared'
    } catch (problem) {
      if (problem instanceof DOMException && problem.name === 'AbortError') return 'cancelled'
    }
  }
  if (window.isSecureContext && navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(text)
      return 'copied'
    } catch {
      // Shown to copy by hand below.
    }
  }
  openTextSheet(title, text)
  return 'shown'
}

function openTextSheet(title: string, text: string): void {
  const area = el('textarea', { class: 'textarea share-text', readonly: true, rows: 12, 'aria-label': `${title} as text` })
  area.value = text
  const done = el('button', { type: 'button', class: 'button button--primary', text: 'Done' })
  const sheet = openSheet({ title, content: el('div', { class: 'stack' }, el('p', { class: 'field-hint', text: 'Copy the text and paste it where you like.' }), area), footer: [done] })
  done.addEventListener('click', () => sheet.close())
  area.focus()
  area.select()
}
