import type { PageContext } from '../app/pages.js'
import { pageHeading } from '../shared/page-chrome.js'

// Recipes and the inbox are two tabs of one section. The inbox tab shows the
// pending count once the shell has it.
export function recipesHeading(context: PageContext, active: 'library' | 'inbox', actions?: HTMLElement[]): { element: HTMLElement, dispose: () => void } {
  const build = (): HTMLElement => pageHeading(context, {
    title: 'Recipes',
    actions,
    tabs: [
      { label: 'Library', href: '/recipes', active: active === 'library' },
      { label: 'Inbox', href: '/recipes/inbox', active: active === 'inbox', count: context.badgeCount('/recipes') }
    ]
  })
  let element = build()
  const refresh = (): void => {
    const next = build()
    element.replaceWith(next)
    element = next
  }
  document.addEventListener('platai:badges', refresh)
  return { get element() { return element }, dispose: () => document.removeEventListener('platai:badges', refresh) }
}
