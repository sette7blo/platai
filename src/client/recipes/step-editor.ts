import { el, icon } from '../shared/dom.js'
import { ICONS } from '../shared/icons.js'
import type { EditableStep } from './editor-model.js'
import { groupItems, moveInGroups, renameGroup } from './groups.js'
import { groupHeader, rowActions, type ListEditor } from './ingredient-editor.js'

// Grows with its content, so long steps stay readable on a phone.
function fit(area: HTMLTextAreaElement): void {
  area.style.height = 'auto'
  area.style.height = `${area.scrollHeight + 2}px`
}

export function stepEditor(initial: EditableStep[], onChange: () => void): ListEditor<EditableStep> {
  let steps = initial.map((step) => ({ ...step }))
  const list = el('div', { class: 'editor-list' })
  const error = el('p', { class: 'field-error', role: 'alert', hidden: true })

  function set(next: EditableStep[]): void {
    steps = next
    render()
    onChange()
  }

  function row(step: EditableStep, index: number): HTMLElement {
    const area = el('textarea', { class: 'textarea editor-step-text', rows: 2, maxlength: 2000, 'aria-label': `Step ${index + 1}` })
    area.value = step.text
    area.addEventListener('input', () => { step.text = area.value; fit(area); onChange() })
    requestAnimationFrame(() => fit(area))
    return el('div', { class: 'editor-step' },
      el('span', { class: 'editor-step-number', text: String(index + 1).padStart(2, '0'), 'aria-hidden': 'true' }),
      area,
      rowActions(`step ${index + 1}`, index, steps.length, (action) => {
        if (action === 'remove') set(steps.filter((_, i) => i !== index))
        else set(moveInGroups(steps, index, action === 'up' ? -1 : 1))
      }))
  }

  function render(): void {
    let index = 0
    list.replaceChildren(...groupItems(steps).map(({ group, items }) => {
      const start = index
      const rows = items.map((step) => row(step, index++))
      return el('div', { class: 'editor-run' },
        group !== null ? groupHeader(group, 'Step', (name) => set(renameGroup(steps, start, name))) : null,
        ...rows)
    }))
    if (!steps.length) list.append(el('p', { class: 'muted', text: 'No steps yet.' }))
  }

  const lastGroup = (): string | null => steps.at(-1)?.group ?? null
  const add = el('button', { type: 'button', class: 'button button--small' }, icon(ICONS.plus, 16), 'Step')
  add.addEventListener('click', () => {
    set([...steps, { group: lastGroup(), text: '' }])
    list.querySelectorAll<HTMLTextAreaElement>('.editor-step-text').item(steps.length - 1)?.focus()
  })
  const addGroup = el('button', { type: 'button', class: 'button button--small' }, icon(ICONS.plus, 16), 'Group')
  addGroup.addEventListener('click', () => {
    set([...steps, { group: `Group ${new Set(steps.map((step) => step.group)).size + 1}`, text: '' }])
    list.querySelector<HTMLInputElement>('.editor-run:last-child .editor-group-name')?.select()
  })

  render()
  return {
    element: el('div', { class: 'stack' }, error, list, el('div', { class: 'row' }, add, addGroup)),
    value: () => steps,
    showError(message) {
      error.hidden = !message
      error.textContent = message ?? ''
    }
  }
}
