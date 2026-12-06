import { el, icon } from '../shared/dom.js'
import { ICONS } from '../shared/icons.js'
import { sectionTitle } from '../shared/page-chrome.js'
import { ApiError } from '../shared/http.js'
import type { Capabilities } from '../app/capabilities.js'
import { importJson, importPhoto, importText, importUrl, type ImportDraft, type JsonImport } from './api.js'
import { shrinkPhoto } from './photo.js'
import { findUrl } from './shared-url.js'

const MAX_JSON_BYTES = 5 * 1024 * 1024
const MAX_TEXT_CHARS = 20000
const READING = 'Reading the recipe. This can take up to a minute.'

function errorText(error: unknown): string {
  return error instanceof ApiError ? error.message : 'The import failed.'
}

// What a JSON import added and skipped, in words.
export function jsonSummary(result: JsonImport): string {
  const added = result.recipes.length
  const parts = [added === 1 ? `Added "${result.recipes[0].name}".` : `Added ${added} recipes.`]
  if (!added) parts[0] = 'No recipe was added.'
  if (result.skipped.length) {
    parts.push(`${result.skipped.length} could not be added: ${result.skipped.slice(0, 5).map((item) => `${item.name} (${item.error})`).join('; ')}${result.skipped.length > 5 ? '; ...' : ''}.`)
  }
  return parts.join(' ')
}

// Text and photo import appear only when the server has AI (and, for photos,
// a vision model) set up. A link, text or photo goes to `onImported` to be
// finished in the editor; one recipe from JSON goes to `onAdded`.
export function importForm(initialUrl: string, capabilities: Capabilities, onImported: (item: ImportDraft) => void, onAdded: (slug: string) => void): HTMLElement {
  const result = el('div', { role: 'status' })
  const show = (kind: 'error' | 'success' | 'info', text: string): void => {
    result.replaceChildren(el('p', { class: `message message--${kind}`, text }))
  }

  // From a web page
  const url = el('input', { type: 'url', inputmode: 'url', id: 'import-url', value: initialUrl, placeholder: 'Paste a recipe link', autocomplete: 'off', enterkeyhint: 'go' })
  const fetchButton = el('button', { type: 'submit', class: 'button button--accent', text: 'Import' })
  const urlForm = el('form', { class: 'import-url' }, el('label', { class: 'search-field', 'aria-label': 'Recipe web page' }, icon(ICONS.link, 18), url), fetchButton)
  urlForm.addEventListener('submit', async (event) => {
    event.preventDefault()
    const value = findUrl(url.value) || url.value.trim()
    if (!value) return
    url.value = value
    fetchButton.disabled = true
    fetchButton.textContent = 'Importing...'
    result.replaceChildren()
    try {
      const item = await importUrl(value)
      url.value = ''
      onImported(item)
    } catch (error) {
      show('error', errorText(error))
    } finally {
      fetchButton.disabled = false
      fetchButton.textContent = 'Import'
    }
  })

  // From JSON, pasted or from a file
  const json = el('textarea', { class: 'textarea', rows: 5, id: 'import-json', placeholder: '{ "@type": "Recipe", ... }', spellcheck: false })
  const file = el('input', { type: 'file', accept: '.json,application/json,application/ld+json', class: 'visually-hidden', id: 'import-json-file' })
  const jsonButton = el('button', { type: 'submit', class: 'button button--primary button--small', text: 'Import JSON' })
  const jsonForm = el('form', { class: 'stack' }, json,
    el('div', { class: 'row' }, jsonButton, el('label', { class: 'button button--small', for: 'import-json-file' }, icon(ICONS.upload, 16), 'Choose a file'), file))

  async function submitJson(text: string): Promise<void> {
    if (!text.trim()) return
    jsonButton.disabled = true
    result.replaceChildren()
    try {
      const added = await importJson(text)
      json.value = ''
      if (added.recipes.length === 1 && !added.skipped.length) {
        onAdded(added.recipes[0].slug)
        return
      }
      show(added.recipes.length ? 'success' : 'error', jsonSummary(added))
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

  // From pasted text (AI)
  const text = el('textarea', { class: 'textarea', rows: 6, id: 'import-text', maxlength: MAX_TEXT_CHARS, placeholder: 'Paste a recipe: its name, ingredients and steps' })
  const textButton = el('button', { type: 'submit', class: 'button button--primary button--small', text: 'Read recipe' })
  const textForm = el('form', { class: 'stack' }, text, el('div', { class: 'row' }, textButton))
  textForm.addEventListener('submit', async (event) => {
    event.preventDefault()
    if (!text.value.trim()) return
    textButton.disabled = true
    show('info', READING)
    try {
      const item = await importText(text.value)
      text.value = ''
      onImported(item)
    } catch (error) {
      show('error', errorText(error))
    } finally {
      textButton.disabled = false
    }
  })

  // From a photo (AI with vision): the phone offers the camera or the library.
  const photo = el('input', { type: 'file', accept: 'image/*', class: 'visually-hidden', id: 'import-photo' })
  const photoLabel = el('label', { class: 'button button--small', for: 'import-photo' }, icon(ICONS.upload, 16), 'Photo')
  photo.addEventListener('change', async () => {
    const chosen = photo.files?.[0]
    photo.value = ''
    if (!chosen) return
    photoLabel.classList.add('is-busy')
    photo.disabled = true
    show('info', READING)
    try {
      onImported(await importPhoto(await shrinkPhoto(chosen)))
    } catch (error) {
      show('error', errorText(error))
    } finally {
      photoLabel.classList.remove('is-busy')
      photo.disabled = false
    }
  })

  // The other ways in, as one row of buttons; Paste text and JSON open their
  // form below, one at a time.
  const panels: HTMLElement[] = []
  const toggles: HTMLButtonElement[] = []
  const way = (label: string, iconPaths: readonly string[], id: string, ...content: HTMLElement[]): HTMLButtonElement => {
    const panel = el('div', { class: 'field import-panel', id, hidden: true }, ...content)
    const toggle = el('button', { type: 'button', class: 'button button--small', 'aria-expanded': 'false', 'aria-controls': id }, icon(iconPaths, 16), label)
    toggle.addEventListener('click', () => {
      const opening = panel.hidden
      panels.forEach((other) => { other.hidden = true })
      toggles.forEach((other) => other.setAttribute('aria-expanded', 'false'))
      panel.hidden = !opening
      toggle.setAttribute('aria-expanded', String(opening))
      if (opening) panel.querySelector<HTMLElement>('textarea, input')?.focus()
    })
    panels.push(panel)
    toggles.push(toggle)
    return toggle
  }
  const textWay = capabilities.ai
    ? way('Paste text', ICONS.edit, 'import-text-panel',
      el('label', { class: 'field-hint', for: 'import-text', text: 'From a message, a note or a page without recipe data. AI reads it; you check it before saving.' }),
      textForm)
    : null
  const jsonWay = way('JSON', ICONS.download, 'import-json-panel',
    el('label', { class: 'field-label', for: 'import-json', text: 'schema.org Recipe JSON or a Platai export' }),
    jsonForm)
  const others = el('div', { class: 'import-ways' },
    el('span', { class: 'field-label', text: 'No link?' }),
    el('div', { class: 'import-ways-buttons' }, capabilities.aiVision ? photoLabel : null, textWay, jsonWay),
    capabilities.aiVision ? photo : null)

  return el('section', { class: 'card import-card', 'aria-labelledby': 'import-card' },
    sectionTitle('Import a recipe', 'import-card'),
    el('div', { class: 'field' },
      urlForm,
      el('span', { class: 'field-hint', text: 'Most recipe sites work. Paste the address, or share a page to Platai from your phone.' })),
    others,
    ...panels,
    result)
}
