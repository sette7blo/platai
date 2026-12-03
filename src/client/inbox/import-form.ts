import { el, icon } from '../shared/dom.js'
import { ICONS } from '../shared/icons.js'
import { sectionTitle } from '../shared/page-chrome.js'
import { ApiError } from '../shared/http.js'
import { importJson, importUrl, type InboxItem } from './api.js'
import { findUrl } from './shared-url.js'

const MAX_JSON_BYTES = 5 * 1024 * 1024

function errorText(error: unknown): string {
  return error instanceof ApiError ? error.message : 'The import failed.'
}

export function importForm(initialUrl: string, onImported: (items: InboxItem[]) => void): HTMLElement {
  const result = el('div', { role: 'status' })
  const show = (kind: 'error' | 'success', text: string): void => {
    result.replaceChildren(el('p', { class: `message message--${kind}`, text }))
  }

  // From a web page
  const url = el('input', { type: 'url', inputmode: 'url', id: 'inbox-url', value: initialUrl, placeholder: 'Paste a recipe link', autocomplete: 'off', enterkeyhint: 'go' })
  const fetchButton = el('button', { type: 'submit', class: 'button button--accent', text: 'Import' })
  const urlForm = el('form', { class: 'inbox-url' }, el('label', { class: 'search-field', 'aria-label': 'Recipe web page' }, icon(ICONS.link, 18), url), fetchButton)
  urlForm.addEventListener('submit', async (event) => {
    event.preventDefault()
    const value = findUrl(url.value) || url.value.trim()
    if (!value) return
    url.value = value
    fetchButton.disabled = true
    fetchButton.textContent = 'Importing...'
    result.replaceChildren()
    try {
      const items = await importUrl(value)
      url.value = ''
      show('success', `Added "${items[0]?.draft.name ?? 'the recipe'}" to the inbox.`)
      onImported(items)
    } catch (error) {
      show('error', errorText(error))
    } finally {
      fetchButton.disabled = false
      fetchButton.textContent = 'Import'
    }
  })

  // From JSON, pasted or from a file
  const json = el('textarea', { class: 'textarea', rows: 5, id: 'inbox-json', placeholder: '{ "@type": "Recipe", ... }', spellcheck: false })
  const file = el('input', { type: 'file', accept: '.json,application/json,application/ld+json', class: 'visually-hidden', id: 'inbox-json-file' })
  const jsonButton = el('button', { type: 'submit', class: 'button button--primary button--small', text: 'Import JSON' })
  const jsonForm = el('form', { class: 'stack' }, json,
    el('div', { class: 'row' }, jsonButton, el('label', { class: 'button button--small', for: 'inbox-json-file' }, icon(ICONS.upload, 16), 'Choose a file'), file))

  async function submitJson(text: string): Promise<void> {
    if (!text.trim()) return
    jsonButton.disabled = true
    result.replaceChildren()
    try {
      const items = await importJson(text)
      json.value = ''
      show('success', items.length === 1 ? `Added "${items[0].draft.name ?? 'the recipe'}" to the inbox.` : `Added ${items.length} recipes to the inbox.`)
      onImported(items)
    } catch (error) {
      show('error', errorText(error))
    } finally {
      jsonButton.disabled = false
    }
  }

  jsonForm.addEventListener('submit', (event) => {
    event.preventDefault()
    void submitJson(json.value)
  })
  file.addEventListener('change', async () => {
    const chosen = file.files?.[0]
    file.value = ''
    if (!chosen) return
    if (chosen.size > MAX_JSON_BYTES) {
      show('error', 'The file is larger than 5 MB.')
      return
    }
    await submitJson(await chosen.text())
  })

  return el('section', { class: 'card inbox-import', 'aria-labelledby': 'inbox-import' },
    sectionTitle('Import a recipe', 'inbox-import'),
    el('div', { class: 'field' },
      urlForm,
      el('span', { class: 'field-hint', text: 'Most recipe sites work. Paste the address, or share a page to Platai from your phone.' })),
    el('details', { class: 'inbox-json' },
      el('summary', { text: 'Import JSON instead' }),
      el('div', { class: 'field' },
        el('label', { class: 'field-label', for: 'inbox-json', text: 'schema.org Recipe JSON or a Platai export' }),
        jsonForm)),
    result)
}
