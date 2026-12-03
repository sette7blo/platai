import { el, icon } from '../shared/dom.js'
import { ICONS } from '../shared/icons.js'
import { pageEmpty } from '../shared/page-states.js'
import type { Capabilities } from './capabilities.js'
import { brandMark, createNavigation } from './navigation.js'
import { matchPage, type Badge, type PageContext, type PageRoute } from './pages.js'
import { primaryRouteFor } from './routes.js'

export interface ShellOptions {
  capabilities: Capabilities
  pages: PageRoute[]
  badges: Badge[]
}

// Shown for primary destinations whose feature is not built yet.
const COMING: Record<string, string> = {
  '/today': 'What to cook today, from your plan, arrives in version 0.2.',
  '/plan': 'Planning the week, with templates, arrives in version 0.2.',
  '/groceries': 'Grocery lists made from your plan arrive in version 0.3.',
  '/pantry': 'Keeping track of what you have arrives in version 0.3.'
}

function placeholder(main: HTMLElement, path: string): void {
  const route = primaryRouteFor(path)
  main.replaceChildren(
    el('header', { class: 'page-heading' }, el('h1', { text: route.label })),
    pageEmpty({
      eyebrow: 'Coming soon',
      title: `${route.label} is on its way`,
      description: COMING[route.path] ?? 'This section arrives in a later version of Platai.',
      action: { label: 'Go to recipes', href: '/recipes' }
    }))
}

export function mountShell(root: HTMLElement, { capabilities, pages, badges }: ShellOptions): void {
  const navigation = createNavigation()
  const topLead = el('a', { class: 'top-bar-lead' })
  const topTitle = el('span', { class: 'top-bar-title', 'aria-hidden': 'true' })
  const gear = el('a', { href: '/settings', class: 'top-bar-gear', 'aria-label': 'Settings' }, icon(ICONS.settings, 22))
  const topBar = el('header', { class: 'top-bar' }, topLead, topTitle, gear)
  const main = el('main', { class: 'app-main', id: 'main', tabindex: -1 })
  const content = el('div', { class: 'app-content' }, topBar, main)
  root.replaceChildren(el('div', { class: 'app-frame' }, navigation.sidebar, content, navigation.bottom))
  const counts = new Map<string, number>()

  // Phone top bar: the logo, or the way back on a page reached from another.
  function setBack(back: { href: string, label: string } | null): void {
    topLead.className = back ? 'top-bar-lead top-bar-lead--back' : 'top-bar-lead'
    topLead.href = back ? back.href : '/today'
    topLead.setAttribute('aria-label', back ? `Back to ${back.label}` : 'Platai, go to Today')
    topLead.replaceChildren(...(back ? [icon(ICONS.back, 20), back.label] : [brandMark(), el('strong', { text: 'Platai' })]))
  }

  let scrollQueued = false
  document.addEventListener('scroll', () => {
    if (scrollQueued) return
    scrollQueued = true
    requestAnimationFrame(() => {
      scrollQueued = false
      topBar.classList.toggle('top-bar--scrolled', window.scrollY > 48)
    })
  }, { passive: true })

  let cleanup: (() => void) | null = null
  let leaveGuard: (() => string | null) | null = null
  let renderId = 0
  // The address being shown, to go back to when leaving is cancelled.
  let current = ''

  function refreshBadges(): void {
    for (const badge of badges) {
      badge.count().then((count) => {
        counts.set(badge.path, count)
        navigation.setBadge(badge.path, count)
        document.dispatchEvent(new CustomEvent('platai:badges'))
      }, () => navigation.setBadge(badge.path, 0))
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
    setBack(null)
    topTitle.textContent = primaryRouteFor(path).label
    document.documentElement.dataset.section = primaryRouteFor(path).path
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
      setTitle: (title) => {
        if (id !== renderId) return
        document.title = `${title} - Platai`
        topTitle.textContent = title
      },
      setBack: (back) => { if (id === renderId) setBack(back) },
      badgeCount: (badgePath) => counts.get(badgePath) ?? 0,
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
