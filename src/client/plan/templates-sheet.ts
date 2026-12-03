import { el } from '../shared/dom.js'
import { ApiError } from '../shared/http.js'
import { choiceGroup, openSheet } from '../shared/sheet.js'
import { applyTemplate, listTemplates, saveTemplate, type SkippedEntry } from './api.js'
import { formatDay, formatWeek } from './week.js'

const errorText = (problem: unknown): string => problem instanceof ApiError ? problem.message : 'Something went wrong.'

export function openSaveTemplate(week: string, onSaved: (message: string) => void): void {
  const name = el('input', { class: 'input', type: 'text', id: 'template-name', maxlength: 80, required: true, autocomplete: 'off', placeholder: 'Usual week' })
  const status = el('div', { role: 'status' })
  const content = el('form', { class: 'stack', id: 'template-form' },
    el('p', { class: 'muted', text: `Saves the meals of ${formatWeek(week)} to reuse on another week.` }),
    el('div', { class: 'field' }, el('label', { class: 'field-label', for: 'template-name', text: 'Name' }), name),
    status)
  const cancel = el('button', { type: 'button', class: 'button', text: 'Cancel' })
  const save = el('button', { type: 'submit', form: 'template-form', class: 'button button--primary', text: 'Save template' })
  const sheet = openSheet({ title: 'Save week as template', content, footer: [cancel, save] })
  cancel.addEventListener('click', () => sheet.close())
  content.addEventListener('submit', async (event) => {
    event.preventDefault()
    save.disabled = true
    try {
      await saveTemplate(name.value, week)
      sheet.close()
      onSaved(`Saved "${name.value.trim()}".`)
    } catch (problem) {
      status.replaceChildren(el('p', { class: 'message message--error', text: errorText(problem) }))
      save.disabled = false
    }
  })
}

function skippedText(item: SkippedEntry): string {
  const what = item.recipe ?? item.note ?? 'An entry'
  return `${formatDay(item.date)}, ${item.slot}: ${what} (${item.reason === 'archived' ? 'recipe archived' : 'meal slot removed'})`
}

export function openApplyTemplate(week: string, onApplied: (message: string, skipped: string[]) => void): void {
  const status = el('div', { role: 'status' })
  const body = el('div', { class: 'stack' }, el('p', { class: 'muted', text: 'Loading templates...' }))
  const cancel = el('button', { type: 'button', class: 'button', text: 'Cancel' })
  const apply = el('button', { type: 'button', class: 'button button--primary', text: 'Apply', disabled: true })
  const sheet = openSheet({ title: `Apply to ${formatWeek(week)}`, content: el('div', { class: 'stack' }, body, status), footer: [cancel, apply] })
  cancel.addEventListener('click', () => sheet.close())
  let chosen = ''
  let replace = false

  listTemplates().then((templates) => {
    if (!templates.length) {
      body.replaceChildren(el('p', { class: 'muted', text: 'No templates yet. Plan a week, then save it as a template.' }))
      return
    }
    chosen = String(templates[0].id)
    apply.disabled = false
    body.replaceChildren(
      choiceGroup('Template', templates.map((item): [string, string] => [String(item.id), `${item.name} (${item.entryCount})`]), chosen, (value) => { chosen = value }),
      choiceGroup('This week', [['add', 'Add to it'], ['replace', 'Replace it']], 'add', (value) => { replace = value === 'replace' }))
  }, (problem) => body.replaceChildren(el('p', { class: 'message message--error', text: errorText(problem) })))

  apply.addEventListener('click', async () => {
    if (replace && !window.confirm('Replace every meal planned this week with the template?')) return
    apply.disabled = true
    try {
      const result = await applyTemplate(Number(chosen), week, replace)
      sheet.close()
      onApplied(`Added ${result.added} meal${result.added === 1 ? '' : 's'}.`, result.skipped.map(skippedText))
    } catch (problem) {
      status.replaceChildren(el('p', { class: 'message message--error', text: errorText(problem) }))
      apply.disabled = false
    }
  })
}
