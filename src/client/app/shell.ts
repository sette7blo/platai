import { el } from '../shared/dom.js'
import type { Capabilities } from './capabilities.js'
import { createNavigation } from './navigation.js'
import { matchPage, type Badge, type PageContext, type PageRoute } from './pages.js'
import { primaryRouteFor } from './routes.js'

export interface ShellOptions {
  capabilities: Capabilities
  pages: PageRoute[]
  badges: Badge[]
}

// Shown for primary destinations whose feature is not built yet.
function placeholder(main: HTMLElement, path: string): void {
  main.replaceChildren(
    el('h1', { text: primaryRouteFor(path).label }),
    el('p', { class: 'shell-note', text: 'This section arrives in a later version of Platai.' })
  )
}

export function mountShell(root: HTMLElement, { capabilities, pages, badges }: ShellOptions): void {
  const navigation = createNavigation()
  const brand = el('a', { href: '/today', class: 'shell-brand', 'aria-label': 'Platai, go to Today' },
    el('img', { src: '/icons/platai-icon.svg', alt: '', width: 28, height: 28 }),
    el('span', { text: 'Platai' }))
  const header = el('header', { class: 'shell-header' }, brand, navigation.element)
  const main = el('main', { class: 'shell-main', id: 'main', tabindex: -1 })
  root.replaceChildren(header, main)

  let cleanup: (() => void) | null = null
  let leaveGuard: (() => string | null) | null = null
  let renderId = 0
  // The address being shown, to go back to when leaving is cancelled.
  let current = ''

  function refreshBadges(): void {
    for (const badge of badges) {
      badge.count().then((count) => navigation.setBadge(badge.path, count), () => navigation.setBadge(badge.path, 0))
    }
  }

  function mayLeave(): boolean {
    const message = leaveGuard?.()
    return !message || window.confirm(message)
  }

  function render(): void {
    const id = ++renderId
    cleanup?.()
    cleanup = null
    leaveGuard = null
    const path = window.location.pathname
    current = `${path}${window.location.search}`
    navigation.update(path)
    window.scrollTo(0, 0)
    const match = matchPage(pages, path)
    if (!match) {
      document.title = `${primaryRouteFor(path).label} - Platai`
      placeholder(main, path)
      return
    }
    const context: PageContext = {
      path,
      params: match.params,
      query: new URLSearchParams(window.location.search),
      capabilities,
      navigate,
      setTitle: (title) => { if (id === renderId) document.title = `${title} - Platai` },
      setLeaveGuard: (guard) => { if (id === renderId) leaveGuard = guard },
      refreshBadges
    }
    main.replaceChildren()
    document.title = `${primaryRouteFor(path).label} - Platai`
    cleanup = match.route.render(main, context) || null
  }

  function navigate(target: string, { replace = false } = {}): void {
    const url = new URL(target, window.location.origin)
    const next = `${url.pathname}${url.search}`
    if (next === `${window.location.pathname}${window.location.search}` && !replace) return
    if (!mayLeave()) return
    if (replace) history.replaceState(null, '', next)
    else history.pushState(null, '', next)
    render()
  }

  // Same-origin links navigate in place; history handles back and forward.
  root.addEventListener('click', (event) => {
    const link = (event.target as Element).closest('a')
    if (!link || link.origin !== window.location.origin || link.target || link.hasAttribute('download')) return
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
    if (link.pathname.startsWith('/api/') || link.pathname.startsWith('/media/')) return
    event.preventDefault()
    navigate(`${link.pathname}${link.search}`)
  })

  window.addEventListener('popstate', () => {
    if (!mayLeave()) {
      history.pushState(null, '', current)
      return
    }
    render()
  })
  window.addEventListener('beforeunload', (event) => {
    if (leaveGuard?.()) event.preventDefault()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refreshBadges()
  })

  render()
  refreshBadges()
}
