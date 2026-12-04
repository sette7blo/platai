import type { PageContext } from '../app/pages.js'
import { el, icon } from '../shared/dom.js'
import { ICONS } from '../shared/icons.js'
import { iconButton, sectionTitle } from '../shared/page-chrome.js'
import { loadingRegion, pageEmpty, pageError, skeleton } from '../shared/page-states.js'
import { recipeImage } from '../recipes/recipe-card.js'
import { recipesHeading } from '../recipes/section-heading.js'
import { ApiError } from '../shared/http.js'
import { discardItem, listInbox, type InboxItem } from './api.js'

export function sourceLabel(item: Pick<InboxItem, 'sourceType' | 'sourceUrl'>): string {
  if (item.sourceUrl) {
    try {
      return new URL(item.sourceUrl).hostname.replace(/^www\./, '')
    } catch {
      return item.sourceUrl
    }
  }
  const labels: Record<string, string> = { json: 'JSON import', text: 'Pasted text', photo: 'Photo', chef: 'Chef' }
  return labels[item.sourceType] ?? item.sourceType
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
  const discard = el('button', { type: 'button', class: 'button button--small button--quiet', text: 'Discard' })
  discard.addEventListener('click', async () => {
    try {
      if (await confirmDiscard(item)) reload()
    } catch (error) {
      window.alert(error instanceof ApiError ? error.message : 'The item could not be discarded.')
    }
  })
  const others = item.warnings.filter((warning) => !isDuplicateWarning(warning))
  return el('li', { class: 'inbox-item' },
    el('a', { class: 'inbox-item-frame', href: `/recipes/inbox/${item.id}`, tabindex: -1, 'aria-hidden': 'true' }, recipeImage(item.image, 'inbox-item-image')),
    el('div', { class: 'inbox-item-body' },
      el('a', { class: 'inbox-item-name', href: `/recipes/inbox/${item.id}`, text: String(item.draft.name ?? 'Untitled recipe') }),
      el('div', { class: 'row inbox-item-pills' },
        el('span', { class: 'pill' }, icon(ICONS[item.sourceUrl ? 'link' : 'download'], 13), sourceLabel(item)),
        duplicate ? el('span', { class: 'pill pill--warning', text: 'Possible duplicate' }) : null,
        others.length ? el('span', { class: 'pill', text: `${others.length} note${others.length === 1 ? '' : 's'}`, title: others.join('\n') }) : null),
      el('div', { class: 'row' },
        el('a', { class: 'button button--small button--primary', href: `/recipes/inbox/${item.id}`, text: 'Review' }),
        discard)))
}

function listSkeleton(): HTMLElement {
  return loadingRegion('Loading the inbox', 'inbox-list', ...Array.from({ length: 2 }, () =>
    el('div', { class: 'inbox-item' }, skeleton({ aspect: '4 / 3', radius: 'md' }), el('div', { class: 'inbox-item-body' }, skeleton({ height: 16, width: '60%', radius: 'pill' }), skeleton({ height: 12, width: '35%', radius: 'pill' })))))
}

export function renderInbox(main: HTMLElement, context: PageContext): () => void {
  // Shares used to arrive here; they belong on the add page now.
  if (['url', 'text', 'title'].some((key) => context.query.has(key))) {
    context.navigate(`/recipes/add?${context.query.toString()}`, { replace: true })
    return () => {}
  }
  const heading = recipesHeading(context, 'inbox', [iconButton('plus', 'Add a recipe', { href: '/recipes/add', primary: true })])
  context.setTitle('Inbox')
  const count = el('span', { class: 'result-count' })
  const list = el('div', {}, listSkeleton())

  async function reload(): Promise<void> {
    try {
      const items = await listInbox()
      count.textContent = items.length ? `${items.length} waiting` : ''
      list.replaceChildren(items.length
        ? el('ul', { class: 'inbox-list' }, ...items.map((item) => itemCard(item, () => void reload())))
        : pageEmpty({ compact: true, title: 'Nothing to review.', description: 'Recipes you bring in from a link, a photo or text wait here until you approve them.', action: { label: 'Add a recipe', href: '/recipes/add', primary: false } }))
    } catch (error) {
      list.replaceChildren(pageError(error instanceof ApiError ? error.message : 'The inbox could not be loaded.', () => void reload()))
    }
    context.refreshBadges()
  }

  main.append(
    heading.element,
    el('section', { class: 'inbox-queue', 'aria-labelledby': 'inbox-queue' },
      sectionTitle('To review', 'inbox-queue', count),
      list))
  void reload()
  return () => heading.dispose()
}
