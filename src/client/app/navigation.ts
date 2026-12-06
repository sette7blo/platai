import { el, icon } from '../shared/dom.js'
import { ICONS, type IconName } from '../shared/icons.js'
import { PRIMARY_ROUTES, primaryRouteFor } from './routes.js'

const ROUTE_ICONS: Record<string, IconName> = {
  '/today': 'today',
  '/recipes': 'recipes',
  '/plan': 'plan',
  '/groceries': 'groceries',
  '/pantry': 'pantry',
  '/settings': 'settings'
}

export interface Navigation {
  sidebar: HTMLElement
  bottom: HTMLElement
  update: (path: string) => void
}

export function brandMark(): HTMLElement {
  return el('span', { class: 'brand-mark', 'aria-hidden': 'true' }, icon(ICONS.plate, 20))
}

// Two navigations from one list: a sidebar on wide screens (Settings at its
// foot) and a bottom bar on phones (Settings is the top bar's gear there).
export function createNavigation(): Navigation {
  const links: Array<{ path: string, link: HTMLAnchorElement }> = []

  function link(path: string, label: string): HTMLAnchorElement {
    const element = el('a', { href: path, class: 'nav-link' },
      el('span', { class: 'nav-link-icon' }, icon(ICONS[ROUTE_ICONS[path] ?? 'plate'], 22)),
      el('span', { class: 'nav-link-label', text: label }))
    links.push({ path, link: element })
    return element
  }

  const main = PRIMARY_ROUTES.filter((route) => route.path !== '/settings')
  const settings = PRIMARY_ROUTES.find((route) => route.path === '/settings')
  const sidebar = el('aside', { class: 'app-sidebar' },
    el('a', { href: '/today', class: 'sidebar-brand', 'aria-label': 'Platai, go to Today' }, brandMark(), el('strong', { text: 'Platai' })),
    el('nav', { class: 'sidebar-nav', 'aria-label': 'Main' }, ...main.map((route) => link(route.path, route.label))),
    settings ? el('nav', { class: 'sidebar-nav sidebar-nav--foot', 'aria-label': 'Settings' }, link(settings.path, settings.label)) : null)
  const bottom = el('nav', { class: 'bottom-nav', 'aria-label': 'Main' }, ...main.map((route) => link(route.path, route.label)))

  function update(path: string): void {
    const active = primaryRouteFor(path).path
    for (const item of links) {
      item.link.classList.toggle('nav-link--active', item.path === active)
      if (item.path === active) item.link.setAttribute('aria-current', 'page')
      else item.link.removeAttribute('aria-current')
    }
  }

  return { sidebar, bottom, update }
}
