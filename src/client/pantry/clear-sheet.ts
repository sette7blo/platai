import { el, icon } from '../shared/dom.js'
import { ApiError } from '../shared/http.js'
import { ICONS } from '../shared/icons.js'
import { openSheet } from '../shared/sheet.js'
import { clearPantry, type PantryItem } from './api.js'

const itemsText = (count: number): string => `${count} item${count === 1 ? '' : 's'}`

// Empties the pantry, staples kept unless the box is unticked.
export function openClearPantry(items: PantryItem[], onCleared: (message: string) => void): void {
  const staples = items.filter((item) => item.staple).length
  const keep = el('input', { type: 'checkbox', id: 'pantry-keep-staples', checked: staples > 0 })
  const count = el('p', {})
  const status = el('div', { role: 'status' })
  const clear = el('button', { type: 'button', class: 'button button--danger' }, icon(ICONS.trash, 16), 'Clear pantry')
  const describe = (): void => {
    const removing = keep.checked ? items.length - staples : items.length
    count.textContent = `This removes ${itemsText(removing)}${keep.checked && staples ? ` and keeps ${staples} staple${staples === 1 ? '' : 's'}` : ''}. It cannot be undone.`
    clear.disabled = removing === 0
  }
  keep.addEventListener('change', describe)
  const content = el('div', { class: 'stack' },
    count,
    staples ? el('label', { class: 'check' }, keep, el('span', { text: 'Keep staples' })) : '',
    status)
  const cancel = el('button', { type: 'button', class: 'button', text: 'Cancel' })
  const sheet = openSheet({ title: 'Clear the pantry', content, footer: [cancel, clear] })
  cancel.addEventListener('click', () => sheet.close())
  clear.addEventListener('click', async () => {
    clear.disabled = true
    try {
      const { removed } = await clearPantry(keep.checked)
      sheet.close()
      onCleared(`Removed ${itemsText(removed)}.`)
    } catch (problem) {
      status.replaceChildren(el('p', { class: 'message message--error', text: problem instanceof ApiError ? problem.message : 'The pantry could not be cleared.' }))
      clear.disabled = false
    }
  })
  describe()
}
