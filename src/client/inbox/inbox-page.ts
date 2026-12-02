import type { PageContext } from '../app/pages.js'
import { el } from '../shared/dom.js'
import { ApiError } from '../shared/http.js'
import { discardItem, listInbox, type InboxItem } from './api.js'
import { importForm } from './import-form.js'
import { findUrl } from './shared-url.js'

export function sourceLabel(item: Pick<InboxItem, 'sourceType' | 'sourceUrl'>): string {
  if (item.sourceUrl) {
    try {
      return new URL(item.sourceUrl).hostname.replace(/^www\./, '')
    } catch {
      return item.sourceUrl
    }
  }
  return item.sourceType === 'json' ? 'JSON import' : item.sourceType
}

export function isDuplicateWarning(warning: string): boolean {
  return /duplicate/i.test(warning)
}

export async function confirmDiscard(item: InboxItem): Promise<boolean> {
  if (!window.confirm(`Discard "${item.draft.name ?? 'this recipe'}"? It is removed from the inbox.`)) return false
  await discardItem(item.id)
  return true
}

function itemCard(item: InboxItem, reload: () => void): HTMLElement {
  const duplicate = item.warnings.some(isDuplicateWarning)
  const discard = el('button', { type: 'button', class: 'button button--quiet button--small', text: 'Discard' })
  discard.addEventListener('click', async () => {
    try {
      if (await confirmDiscard(item)) reload()
    } catch (error) {
      window.alert(error instanceof ApiError ? error.message : 'The item could not be discarded.')
    }
  })
  return el('li', { class: 'inbox-item card' },
    item.image ? el('img', { class: 'inbox-item-image', src: item.image, alt: '', loading: 'lazy' }) : el('div', { class: 'inbox-item-image recipe-card-image--empty', 'aria-hidden': 'true' }),
    el('div', { class: 'inbox-item-body' },
      el('strong', { class: 'inbox-item-name', text: String(item.draft.name ?? 'Untitled recipe') }),
      el('span', { class: 'muted inbox-item-source', text: sourceLabel(item) }),
      duplicate ? el('span', { class: 'inbox-flag inbox-flag--duplicate', text: 'Possible duplicate' }) : null,
      item.warnings.length ? el('ul', { class: 'inbox-warnings' }, ...item.warnings.map((warning) => el('li', { text: warning }))) : null,
      el('div', { class: 'row' },
        el('a', { class: 'button button--primary button--small', href: `/recipes/inbox/${item.id}`, text: 'Review' }),
        discard)))
}

export function renderInbox(main: HTMLElement, context: PageContext): void {
  context.setTitle('Inbox')
  const list = el('ul', { class: 'inbox-list' })
  const summary = el('p', { class: 'muted', role: 'status', text: 'Loading...' })

  async function reload(): Promise<void> {
    try {
      const items = await listInbox()
      summary.textContent = items.length ? `${items.length} recipe${items.length === 1 ? '' : 's'} to review` : 'Nothing to review. Imported recipes wait here until you approve them.'
      list.replaceChildren(...items.map((item) => itemCard(item, () => void reload())))
    } catch (error) {
      summary.replaceChildren(el('span', { class: 'message message--error', text: error instanceof ApiError ? error.message : 'The inbox could not be loaded.' }))
    }
    context.refreshBadges()
  }

  // A page shared from another app arrives as ?url= or ?text= (see the
  // manifest's share_target). It is filled in, never fetched without a tap.
  const shared = findUrl(context.query.get('url'), context.query.get('text'), context.query.get('title'))
  if (shared) history.replaceState(null, '', '/recipes/inbox')

  main.append(
    el('p', { class: 'recipe-back' }, el('a', { href: '/recipes', text: 'Recipes' })),
    el('h1', { text: 'Inbox' }),
    importForm(shared, () => void reload()),
    el('h2', { class: 'inbox-heading', text: 'To review' }),
    summary,
    list)
  void reload()
}
