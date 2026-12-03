import { el, icon } from '../shared/dom.js'
import { ICONS } from '../shared/icons.js'
import { ApiError } from '../shared/http.js'
import { createApiKey, listApiKeys, revokeApiKey, type ApiKey } from './api.js'

function formatDate(value: string | null): string {
  if (!value) return 'never'
  const date = new Date(`${value.replace(' ', 'T')}Z`)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

// The body of the API keys row; `onCount` keeps the row's summary current.
export function apiKeysSection(onCount: (count: number) => void): HTMLElement {
  const list = el('ul', { class: 'settings-keys' })
  const message = el('div', { role: 'status' })
  const reveal = el('div')

  function showError(error: unknown): void {
    message.replaceChildren(el('p', { class: 'message message--error', text: error instanceof ApiError ? error.message : 'Something went wrong.' }))
  }

  function row(key: ApiKey): HTMLElement {
    const revoke = el('button', { type: 'button', class: 'button button--small button--danger', text: 'Revoke' })
    revoke.addEventListener('click', async () => {
      if (!window.confirm(`Revoke the key "${key.name}"? Apps using it stop working at once.`)) return
      try {
        await revokeApiKey(key.id)
        await load()
      } catch (error) {
        showError(error)
      }
    })
    return el('li', { class: 'settings-key' },
      el('div', {},
        el('strong', { text: key.name }),
        el('div', { class: 'muted settings-key-meta', text: `${key.prefix}... · created ${formatDate(key.createdAt)} · last used ${formatDate(key.lastUsedAt)}` })),
      revoke)
  }

  async function load(): Promise<void> {
    try {
      const keys = await listApiKeys()
      onCount(keys.length)
      list.replaceChildren(...(keys.length ? keys.map(row) : [el('li', { class: 'settings-key-empty', text: 'No API keys yet.' })]))
    } catch (error) {
      showError(error)
    }
  }

  const name = el('input', { class: 'input', type: 'text', maxlength: 60, placeholder: 'For example: omarchy laptop', 'aria-label': 'New key name', required: true })
  const create = el('button', { type: 'submit', class: 'button button--primary', text: 'Create key' })
  const form = el('form', { class: 'settings-key-form' }, name, create)
  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    message.replaceChildren()
    create.disabled = true
    try {
      const { key, apiKey } = await createApiKey(name.value)
      name.value = ''
      showKey(apiKey.name, key)
      await load()
    } catch (error) {
      showError(error)
    } finally {
      create.disabled = false
    }
  })

  // The full key exists only in this response; it is never shown again.
  function showKey(keyName: string, key: string): void {
    const value = el('input', { class: 'input settings-key-value', type: 'text', readonly: true, value: key, 'aria-label': `New key for ${keyName}` })
    const copy = el('button', { type: 'button', class: 'button button--primary' }, icon(ICONS.copy, 16), 'Copy')
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(key)
        copy.replaceChildren(icon(ICONS.check, 16), 'Copied')
      } catch {
        value.select()
        copy.textContent = 'Select and copy'
      }
    })
    const done = el('button', { type: 'button', class: 'button button--quiet', text: 'Done' })
    done.addEventListener('click', () => reveal.replaceChildren())
    reveal.replaceChildren(el('div', { class: 'message message--warning stack' },
      el('strong', { text: `Copy the key for "${keyName}" now. It will not be shown again.` }),
      el('div', { class: 'row' }, value, copy, done)))
    value.focus()
    value.select()
  }

  void load()
  return el('div', { class: 'settings-fields' },
    el('p', { class: 'field-hint', text: 'Keys let other apps, such as the Omarchy plugin or an agent, use Platai. A request that sends a key must send a valid one.' }),
    reveal, message, form, list)
}
