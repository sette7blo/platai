import { el, icon } from '../shared/dom.js'
import { ICONS, type IconName } from '../shared/icons.js'
import { ApiError, request } from '../shared/http.js'
import { isUnresolved, linesFromParsed, type EditableLine, type ParsedLine } from './editor-model.js'
import { groupItems, moveInGroups, renameGroup } from './groups.js'
import { lineSummary } from './ingredient-summary.js'
import { UNITS } from './units-table.js'

export interface ListEditor<T> {
  element: HTMLElement
  value(): T[]
  showError(message: string | null): void
}

const UNIT_OPTIONS = [...UNITS.values()]
  .filter((unit) => unit.key !== 'to-taste')
  .map((unit) => [unit.key, unit.label[0]] as const)
  .sort((a, b) => a[1].localeCompare(b[1]))

function unitSelect(value: string, label: string): HTMLSelectElement {
  const select = el('select', { class: 'select editor-unit', 'aria-label': label },
    el('option', { value: '', text: 'no unit' }),
    el('option', { value: 'to-taste', text: 'to taste', selected: value === 'to-taste' }),
    ...UNIT_OPTIONS.map(([key, text]) => el('option', { value: key, text, selected: key === value })))
  if (value && !UNITS.has(value)) select.prepend(el('option', { value, text: value, selected: true }))
  return select
}

// Buttons shared by ingredient and step rows: move up, move down, remove.
export function rowActions(label: string, index: number, count: number, act: (action: 'up' | 'down' | 'remove') => void): HTMLElement {
  const button = (action: 'up' | 'down' | 'remove', name: IconName, text: string, disabled = false): HTMLButtonElement => {
    const element = el('button', { type: 'button', class: 'row-action', 'aria-label': `${text} ${label}`, title: text, disabled }, icon(ICONS[name], 16))
    element.addEventListener('click', () => act(action))
    return element
  }
  return el('span', { class: 'editor-row-actions' },
    button('up', 'arrowUp', 'Move up', index === 0),
    button('down', 'arrowDown', 'Move down', index === count - 1),
    button('remove', 'close', 'Remove'))
}

// The heading of a group: rename it, or remove it (its items stay, ungrouped).
export function groupHeader(group: string, label: string, onRename: (name: string | null) => void): HTMLElement {
  const input = el('input', { class: 'input editor-group-name', type: 'text', value: group, maxlength: 100, 'aria-label': `${label} group name` })
  input.addEventListener('change', () => onRename(input.value.trim() || null))
  const remove = el('button', { type: 'button', class: 'button button--small button--quiet', text: 'Ungroup' })
  remove.addEventListener('click', () => onRename(null))
  return el('div', { class: 'editor-group' }, input, remove)
}

export function ingredientEditor(initial: EditableLine[], onChange: () => void): ListEditor<EditableLine> {
  let lines = initial.map((line) => ({ ...line }))
  // Rows show as one line of text and open to their fields when tapped; a
  // line that needs attention, or was just added, starts open.
  const open = new WeakSet<EditableLine>(lines.filter(isUnresolved))
  const list = el('div', { class: 'editor-list' })
  const error = el('p', { class: 'field-error', role: 'alert', hidden: true })

  function set(next: EditableLine[]): void {
    lines = next
    render()
    onChange()
  }

  function row(line: EditableLine, index: number): HTMLElement {
    const number = index + 1
    const element = el('div', { class: 'editor-line' })
    const hint = el('p', { class: 'editor-line-hint' })
    const summaryText = el('span', { class: 'editor-line-text' })
    const optionalTag = el('span', { class: 'editor-line-tag', text: 'Optional' })
    const summary = el('button', { type: 'button', class: 'editor-line-summary', 'aria-label': `Edit line ${number}` },
      summaryText, optionalTag, icon(ICONS.edit, 16))
    const fields = el('div', { class: 'editor-line-fields' })
    const refresh = (): void => {
      const unresolved = isUnresolved(line)
      element.classList.toggle('editor-line--unresolved', unresolved)
      hint.hidden = !unresolved
      hint.textContent = unresolved ? `No ingredient recognized${line.original ? ` in "${line.original}"` : ''}. Fill in the food, or keep it as a note.` : ''
      const text = lineSummary(line)
      summaryText.textContent = text || 'New ingredient'
      summaryText.classList.toggle('muted', !text)
      optionalTag.hidden = !line.optional
    }
    const show = (opened: boolean): void => {
      if (opened) open.add(line)
      else open.delete(line)
      element.classList.toggle('editor-line--open', opened)
      summary.hidden = opened
      fields.hidden = !opened
    }
    summary.addEventListener('click', () => {
      show(true)
      fields.querySelector<HTMLInputElement>('.editor-food')?.focus()
    })
    const input = (key: 'amount' | 'food' | 'note', attributes: Record<string, string | number>): HTMLInputElement => {
      const field = el('input', { class: `input editor-${key}`, type: 'text', value: line[key], ...attributes })
      field.addEventListener('input', () => {
        line[key] = field.value
        if (key === 'food') line.foodPlural = null
        refresh()
        onChange()
      })
      return field
    }
    const unit = unitSelect(line.unit, `Unit, line ${number}`)
    unit.addEventListener('change', () => { line.unit = unit.value; refresh(); onChange() })
    const optional = el('input', { type: 'checkbox', checked: line.optional })
    optional.addEventListener('change', () => { line.optional = optional.checked; refresh(); onChange() })
    const done = el('button', { type: 'button', class: 'button button--small', text: 'Done' })
    done.addEventListener('click', () => {
      show(false)
      summary.focus()
    })

    fields.append(
      el('div', { class: 'editor-line-main' },
        input('amount', { 'aria-label': `Amount, line ${number}`, placeholder: 'Qty', inputmode: 'decimal', maxlength: 20 }),
        unit,
        input('food', { 'aria-label': `Ingredient, line ${number}`, placeholder: 'Ingredient', maxlength: 100 })),
      el('div', { class: 'editor-line-extra' },
        input('note', { 'aria-label': `Note, line ${number}`, placeholder: 'Note (chopped, at room temperature)', maxlength: 300 }),
        el('label', { class: 'check' }, optional, el('span', { text: 'Optional' }))),
      hint,
      el('div', { class: 'editor-line-bar' },
        rowActions(`line ${number}`, index, lines.length, (action) => {
          if (action === 'remove') return set(lines.filter((_, i) => i !== index))
          const next = moveInGroups(lines, index, action === 'up' ? -1 : 1)
          // Moving into another group copies the line; keep the copy open.
          const moved = next.includes(line) ? line : next[index]
          if (open.has(line)) open.add(moved)
          set(next)
        }),
        done))
    element.append(summary, fields)
    refresh()
    show(open.has(line))
    return element
  }

  function render(): void {
    let index = 0
    list.replaceChildren(...groupItems(lines).map(({ group, items }) => {
      const start = index
      const rows = items.map((line) => row(line, index++))
      return el('div', { class: 'editor-run' },
        group !== null ? groupHeader(group, 'Ingredient', (name) => set(renameGroup(lines, start, name))) : null,
        ...rows)
    }))
    if (!lines.length) list.append(el('p', { class: 'muted', text: 'No ingredients yet. Paste a list below or add lines one by one.' }))
  }

  const lastGroup = (): string | null => lines.at(-1)?.group ?? null
  const blank = (group: string | null): EditableLine => ({ group, amount: '', unit: '', food: '', note: '', optional: false, original: null })

  const addLine = el('button', { type: 'button', class: 'button button--small' }, icon(ICONS.plus, 16), 'Line')
  addLine.addEventListener('click', () => {
    const line = blank(lastGroup())
    open.add(line)
    set([...lines, line])
    list.querySelectorAll<HTMLInputElement>('.editor-amount').item(lines.length - 1)?.focus()
  })
  const addGroup = el('button', { type: 'button', class: 'button button--small' }, icon(ICONS.plus, 16), 'Group')
  addGroup.addEventListener('click', () => {
    const line = blank(`Group ${new Set(lines.map((item) => item.group)).size + 1}`)
    open.add(line)
    set([...lines, line])
    list.querySelector<HTMLInputElement>('.editor-run:last-child .editor-group-name')?.select()
  })

  const paste = el('textarea', { class: 'textarea', rows: 4, 'aria-label': 'Paste ingredients', placeholder: 'Paste ingredients, one per line.\n2 cups flour\n3 eggs\nFor the sauce:' })
  const parse = el('button', { type: 'button', class: 'button button--primary button--small', text: 'Add these lines' })
  parse.addEventListener('click', async () => {
    const texts = paste.value.split('\n').map((text) => text.trim()).filter(Boolean)
    if (!texts.length) return
    parse.disabled = true
    try {
      const { lines: parsed } = await request<{ lines: ParsedLine[] }>('/api/ingredients/parse', { method: 'POST', body: { lines: texts } })
      paste.value = ''
      showError(null)
      const added = linesFromParsed(parsed, lastGroup())
      added.filter(isUnresolved).forEach((line) => open.add(line))
      set([...lines.filter((line) => !isBlank(line)), ...added])
    } catch (problem) {
      showError(problem instanceof ApiError ? problem.message : 'The lines could not be read.')
    } finally {
      parse.disabled = false
    }
  })

  const isBlank = (line: EditableLine): boolean => !line.amount.trim() && !line.unit && !line.food.trim() && !line.note.trim()

  function showError(message: string | null): void {
    error.hidden = !message
    error.textContent = message ?? ''
  }

  render()
  return {
    element: el('div', { class: 'stack' },
      error,
      list,
      el('div', { class: 'row' }, addLine, addGroup),
      el('div', { class: 'editor-paste' }, el('p', { class: 'field-label', text: 'Paste a list' }), paste, el('div', { class: 'row' }, parse))),
    value: () => lines,
    showError
  }
}
