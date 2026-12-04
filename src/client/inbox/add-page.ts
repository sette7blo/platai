import type { PageContext } from '../app/pages.js'
import { el, icon } from '../shared/dom.js'
import { ICONS } from '../shared/icons.js'
import { pageHeading, sectionTitle } from '../shared/page-chrome.js'
import type { InboxItem } from './api.js'
import { importForm } from './import-form.js'
import { findUrl } from './shared-url.js'

// Every way to add a recipe. An import opens its review page; several at once
// (a JSON file) open the inbox.
export function renderAddRecipe(main: HTMLElement, context: PageContext): void {
  const heading = pageHeading(context, { title: 'Add a recipe', back: { href: '/recipes', label: 'Recipes' } })

  // A page shared from another app arrives as ?url= or ?text= (see the
  // manifest's share_target). It is filled in, never fetched without a tap.
  const shared = findUrl(context.query.get('url'), context.query.get('text'), context.query.get('title'))
  if (shared) history.replaceState(null, '', '/recipes/add')

  const imported = (items: InboxItem[]): void => {
    context.refreshBadges()
    context.navigate(items.length === 1 ? `/recipes/inbox/${items[0].id}` : '/recipes/inbox')
  }

  main.append(
    heading,
    importForm(shared, context.capabilities, imported),
    el('section', { class: 'card add-write', 'aria-labelledby': 'add-write' },
      el('div', {},
        sectionTitle('Write it yourself', 'add-write'),
        el('p', { class: 'field-hint', text: 'Type in a family recipe or one from a book.' })),
      el('a', { class: 'button', href: '/recipes/new' }, icon(ICONS.edit, 16), 'New recipe')))
}
