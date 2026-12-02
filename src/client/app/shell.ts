import type { Capabilities } from './capabilities.js'
import { PRIMARY_ROUTES, primaryRouteFor } from './routes.js'

function renderNav(nav: HTMLElement, path: string): void {
  const active = primaryRouteFor(path)
  nav.replaceChildren(...PRIMARY_ROUTES.map((route) => {
    const link = document.createElement('a')
    link.href = route.path
    link.textContent = route.label
    link.className = 'shell-nav-link'
    if (route === active) link.setAttribute('aria-current', 'page')
    return link
  }))
}

// Placeholder until each feature mounts its own page here.
function renderPage(main: HTMLElement, path: string): void {
  const route = primaryRouteFor(path)
  const heading = document.createElement('h1')
  heading.textContent = route.label
  const note = document.createElement('p')
  note.className = 'shell-note'
  note.textContent = 'This section is not built yet.'
  main.replaceChildren(heading, note)
}

export function mountShell(root: HTMLElement, _capabilities: Capabilities): void {
  const header = document.createElement('header')
  header.className = 'shell-header'
  const brand = document.createElement('a')
  brand.href = '/today'
  brand.className = 'shell-brand'
  brand.textContent = 'Platai'
  const nav = document.createElement('nav')
  nav.className = 'shell-nav'
  nav.setAttribute('aria-label', 'Main')
  header.append(brand, nav)

  const main = document.createElement('main')
  main.className = 'shell-main'
  root.replaceChildren(header, main)

  const render = (): void => {
    const path = window.location.pathname
    renderNav(nav, path)
    renderPage(main, path)
  }

  // Same-origin links navigate in place; history handles back and forward.
  root.addEventListener('click', (event) => {
    const link = (event.target as Element).closest('a')
    if (!link || link.origin !== window.location.origin || event.metaKey || event.ctrlKey) return
    event.preventDefault()
    if (link.pathname !== window.location.pathname) history.pushState(null, '', link.pathname)
    render()
  })
  window.addEventListener('popstate', render)
  render()
}
