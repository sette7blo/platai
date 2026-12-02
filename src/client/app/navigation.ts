import { el, icon } from '../shared/dom.js'
import { PRIMARY_ROUTES, primaryRouteFor } from './routes.js'

// Line icons for the primary destinations (24-unit grid).
const ICONS: Record<string, string[]> = {
  '/today': ['M12 3v2', 'M12 19v2', 'M4.9 4.9l1.4 1.4', 'M17.7 17.7l1.4 1.4', 'M3 12h2', 'M19 12h2', 'M4.9 19.1l1.4-1.4', 'M17.7 6.3l1.4-1.4', 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0z'],
  '/recipes': ['M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5z', 'M5 19.5A1.5 1.5 0 0 0 6.5 21H19v-3', 'M9 7h6', 'M9 10.5h4'],
  '/plan': ['M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z', 'M4 10h16', 'M9 4v16', 'M8 2v3', 'M16 2v3'],
  '/groceries': ['M3 7h18l-1.6 10.4A2 2 0 0 1 17.4 19H6.6a2 2 0 0 1-2-1.6z', 'M8 7l3-4', 'M16 7l-3-4', 'M9 11v4', 'M15 11v4'],
  '/pantry': ['M7 3h10v3H7z', 'M6 6h12a1 1 0 0 1 1 1v12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7a1 1 0 0 1 1-1z', 'M9 12h6'],
  '/settings': ['M4 7h8', 'M16 7h4', 'M14 5v4', 'M4 12h3', 'M11 12h9', 'M9 10v4', 'M4 17h11', 'M19 17h1', 'M17 15v4']
}

export interface Navigation {
  element: HTMLElement
  update: (path: string) => void
  setBadge: (path: string, count: number) => void
}

// One nav serves both layouts: CSS places it as a top bar on wide screens
// and a bottom bar on phones.
export function createNavigation(): Navigation {
  const links = new Map<string, HTMLAnchorElement>()
  const badges = new Map<string, HTMLElement>()
  const element = el('nav', { class: 'shell-nav', 'aria-label': 'Main' })
  for (const route of PRIMARY_ROUTES) {
    const badge = el('span', { class: 'shell-nav-badge', hidden: true })
    const link = el('a', { href: route.path, class: 'shell-nav-link' },
      el('span', { class: 'shell-nav-icon' }, icon(ICONS[route.path] ?? [], 22), badge),
      el('span', { class: 'shell-nav-label', text: route.label }))
    links.set(route.path, link)
    badges.set(route.path, badge)
    element.append(link)
  }

  function update(path: string): void {
    const active = primaryRouteFor(path).path
    for (const [routePath, link] of links) {
      if (routePath === active) link.setAttribute('aria-current', 'page')
      else link.removeAttribute('aria-current')
    }
  }

  function setBadge(path: string, count: number): void {
    const badge = badges.get(path)
    const link = links.get(path)
    if (!badge || !link) return
    badge.hidden = count <= 0
    badge.textContent = count > 99 ? '99+' : String(count)
    const label = PRIMARY_ROUTES.find((route) => route.path === path)?.label ?? ''
    link.setAttribute('aria-label', count > 0 ? `${label}, ${count} waiting` : label)
  }

  return { element, update, setBadge }
}
