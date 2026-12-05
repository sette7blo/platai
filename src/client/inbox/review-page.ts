import type { PageContext } from '../app/pages.js'
import { el, icon } from '../shared/dom.js'
import { ICONS } from '../shared/icons.js'
import { pageHeading } from '../shared/page-chrome.js'
import { pageEmpty, pageError } from '../shared/page-states.js'
import { ApiError } from '../shared/http.js'
import { draftFromImport } from '../recipes/editor-model.js'
import { mountRecipeForm } from '../recipes/recipe-form.js'
import { openChef } from '../chef/chef-sheet.js'
import { openPictureSheet } from '../chef/picture-sheet.js'
import { planApproved } from '../chef/plan-store.js'
import { openPlan } from '../chef/plan-view.js'
import { approveItem, getInboxItem, saveDraft, setItemImage, type InboxItem } from './api.js'
import { confirmDiscard, isDuplicateWarning, sourceLabel } from './inbox-page.js'

// The imported picture, with Make a picture when an image model is set.
// It changes on the item at once; approving gives it to the recipe.
function pictureArea(item: InboxItem, context: PageContext): HTMLElement | null {
  const aiImage = context.capabilities.aiImage
  if (!item.image && !aiImage) return null
  const area = el('div', { class: 'inbox-review-picture' })
  const status = el('div', { role: 'status' })
  const draw = (): void => {
    const buttons: HTMLElement[] = []
    if (aiImage) {
      const make = el('button', { type: 'button', class: 'button button--small' }, icon(ICONS.sparkle, 16), item.image ? 'Another picture' : 'Make a picture')
      make.addEventListener('click', () => {
        const ingredients = Array.isArray(item.draft.ingredients) ? item.draft.ingredients : []
        const lines = ingredients.map((line) => typeof line === 'string' ? line : String((line as { original?: unknown }).original ?? (line as { food?: unknown }).food ?? '')).filter(Boolean)
        const name = String(item.draft.name ?? '').trim()
        if (!name || !lines.length) {
          status.replaceChildren(el('p', { class: 'message message--error', text: 'Save a name and ingredients first.' }))
          return
        }
        openPictureSheet({ name, description: typeof item.draft.description === 'string' ? item.draft.description : undefined, recipeIngredient: lines }, name, async (image) => {
          item = await setItemImage(item.id, image)
          draw()
        })
      })
      buttons.push(make)
    }
    if (item.image) {
      const remove = el('button', { type: 'button', class: 'button button--small button--quiet', text: 'Remove picture' })
      remove.addEventListener('click', async () => {
        try {
          item = await setItemImage(item.id, null)
          draw()
        } catch (error) {
          status.replaceChildren(el('p', { class: 'message message--error', text: error instanceof ApiError ? error.message : 'The picture could not be removed.' }))
        }
      })
      buttons.push(remove)
    }
    area.replaceChildren(
      item.image ? el('img', { class: 'inbox-review-image', src: item.image, alt: '' }) : el('p', { class: 'muted', text: 'No picture.' }),
      el('div', { class: 'row' }, ...buttons),
      status)
  }
  draw()
  return area
}

function intro(item: InboxItem, context: PageContext): HTMLElement {
  const discard = el('button', { type: 'button', class: 'button button--small button--quiet inbox-discard' }, icon(ICONS.trash, 16), 'Discard')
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
  const source = item.sourceUrl && /^https?:\/\//i.test(item.sourceUrl)
    ? el('a', { class: 'recipe-source', href: item.sourceUrl, target: '_blank', rel: 'noopener noreferrer' }, icon(ICONS.link, 15), sourceLabel(item))
    : el('span', { class: 'pill', text: sourceLabel(item) })
  return el('section', { class: 'card inbox-review', 'aria-label': 'Import details' },
    pictureArea(item, context),
    el('div', { class: 'inbox-review-body' },
      el('p', { class: 'muted', text: 'Check the recipe below, then approve it to add it to your library.' }),
      source,
      item.warnings.length ? el('ul', { class: 'inbox-warnings' },
        ...item.warnings.map((warning) => el('li', { class: isDuplicateWarning(warning) ? 'inbox-warning--duplicate' : '', text: warning }))) : null,
      el('div', { class: 'row' }, discard)))
}

export function renderReview(main: HTMLElement, context: PageContext): void {
  const id = Number(context.params.id)
  context.setBack({ href: '/recipes/inbox', label: 'Inbox' })
  main.append(el('p', { class: 'muted', text: 'Loading...' }))
  getInboxItem(id).then((item) => {
    main.replaceChildren()
    if (item.status !== 'pending') {
      main.append(
        pageHeading(context, { title: 'Review import', back: { href: '/recipes/inbox', label: 'Inbox' } }),
        pageEmpty({ title: 'Already discarded', action: { label: 'Back to the inbox', href: '/recipes/inbox' } }))
      return
    }
    mountRecipeForm(main, context, {
      title: 'Review import',
      draft: draftFromImport(item.draft),
      image: null,
      saveLabel: 'Approve',
      cancelHref: '/recipes/inbox',
      back: { href: '/recipes/inbox', label: 'Inbox' },
      intro: intro(item, context),
      // The edited draft is kept on the item first, so a failed approve
      // (a validation error) loses nothing.
      async save(payload) {
        await saveDraft(item.id, payload)
        const recipe = await approveItem(item.id)
        context.refreshBadges()
        // A new dish from a Chef plan goes back to that plan, ready to add.
        if (planApproved(item.id, recipe)) setTimeout(() => openChef(context.capabilities, openPlan), 0)
        return `/recipes/${recipe.slug}`
      }
    })
  }, (error) => {
    const missing = error instanceof ApiError && error.status === 404
    main.replaceChildren(
      pageHeading(context, { title: 'Review import', back: { href: '/recipes/inbox', label: 'Inbox' } }),
      missing
        ? pageEmpty({ title: 'Not in the inbox', description: 'It was approved or removed already.', action: { label: 'Back to the inbox', href: '/recipes/inbox' } })
        : pageError(error instanceof ApiError ? error.message : 'The item could not be loaded.', () => context.navigate(context.path, { replace: true })))
  })
}
