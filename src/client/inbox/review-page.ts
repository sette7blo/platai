import type { PageContext } from '../app/pages.js'
import { el } from '../shared/dom.js'
import { ApiError } from '../shared/http.js'
import { draftFromImport } from '../recipes/editor-model.js'
import { mountRecipeForm } from '../recipes/recipe-form.js'
import { approveItem, getInboxItem, saveDraft, type InboxItem } from './api.js'
import { confirmDiscard, isDuplicateWarning, sourceLabel } from './inbox-page.js'

function intro(item: InboxItem, context: PageContext): HTMLElement {
  const discard = el('button', { type: 'button', class: 'button button--danger button--small', text: 'Discard' })
  discard.addEventListener('click', async () => {
    try {
      if (!(await confirmDiscard(item))) return
      context.setLeaveGuard(null)
      context.refreshBadges()
      context.navigate('/recipes/inbox', { replace: true })
    } catch (error) {
      window.alert(error instanceof ApiError ? error.message : 'The item could not be discarded.')
    }
  })
  let source: HTMLElement = el('span', { text: sourceLabel(item) })
  if (item.sourceUrl && /^https?:\/\//i.test(item.sourceUrl)) {
    source = el('a', { href: item.sourceUrl, target: '_blank', rel: 'noopener noreferrer', text: sourceLabel(item) })
  }
  return el('div', { class: 'card inbox-review' },
    item.image ? el('img', { class: 'inbox-item-image', src: item.image, alt: 'Imported image' }) : null,
    el('div', { class: 'stack' },
      el('p', { class: 'muted' }, 'Imported from ', source, '. Check it, then approve to add it to your recipes.'),
      item.warnings.length ? el('ul', { class: 'inbox-warnings' },
        ...item.warnings.map((warning) => el('li', { class: isDuplicateWarning(warning) ? 'inbox-warning--duplicate' : '', text: warning }))) : null,
      el('div', { class: 'row' }, discard)))
}

export function renderReview(main: HTMLElement, context: PageContext): void {
  const id = Number(context.params.id)
  main.append(el('p', { class: 'muted', text: 'Loading...' }))
  getInboxItem(id).then((item) => {
    main.replaceChildren()
    if (item.status !== 'pending') {
      main.append(el('h1', { text: 'Already discarded' }), el('a', { class: 'button', href: '/recipes/inbox', text: 'Back to the inbox' }))
      return
    }
    mountRecipeForm(main, context, {
      title: 'Review import',
      draft: draftFromImport(item.draft),
      image: null,
      saveLabel: 'Approve',
      cancelHref: '/recipes/inbox',
      intro: intro(item, context),
      // The edited draft is kept on the item first, so a failed approve
      // (a validation error) loses nothing.
      async save(payload) {
        await saveDraft(item.id, payload)
        const recipe = await approveItem(item.id)
        context.refreshBadges()
        return `/recipes/${recipe.slug}`
      }
    })
  }, (error) => {
    const missing = error instanceof ApiError && error.status === 404
    main.replaceChildren(
      el('h1', { text: missing ? 'Not in the inbox' : 'Review import' }),
      el('p', { class: missing ? 'muted' : 'message message--error', text: missing ? 'It was approved or removed already.' : error instanceof ApiError ? error.message : 'The item could not be loaded.' }),
      el('a', { class: 'button', href: '/recipes/inbox', text: 'Back to the inbox' }))
  })
}
