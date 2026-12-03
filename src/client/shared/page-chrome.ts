import type { PageContext } from '../app/pages.js'
import { el, icon } from './dom.js'
import { ICONS, type IconName } from './icons.js'

export interface PageTab {
  label: string
  href: string
  active: boolean
  count?: number
}

export interface PageHeadingOptions {
  title: string
  eyebrow?: string
  back?: { href: string, label: string }
  tabs?: PageTab[]
  // Buttons beside the title (favourite, edit).
  actions?: HTMLElement[]
}

// A page's title block. With `back`, the phone top bar shows the way back
// and wide screens show it above the title.
export function pageHeading(context: PageContext, options: PageHeadingOptions): HTMLElement {
  context.setTitle(options.title)
  context.setBack(options.back ?? null)
  const title = el('div', { class: 'page-title-row' },
    el('div', { class: 'page-title' },
      options.eyebrow ? el('p', { class: 'eyebrow', text: options.eyebrow }) : null,
      el('h1', { text: options.title })),
    options.actions?.length ? el('div', { class: 'page-actions' }, ...options.actions) : null)
  return el('header', { class: 'page-heading' },
    options.back ? el('a', { class: 'page-back', href: options.back.href }, icon(ICONS.back, 18), options.back.label) : null,
    title,
    options.tabs?.length ? pageTabs(options.tabs) : null)
}

export function pageTabs(tabs: PageTab[]): HTMLElement {
  return el('nav', { class: 'page-tabs', 'aria-label': 'Sections' }, ...tabs.map((tab) =>
    el('a', { class: `page-tab${tab.active ? ' page-tab--active' : ''}`, href: tab.href, 'aria-current': tab.active ? 'page' : null },
      tab.label,
      tab.count ? el('span', { class: 'page-tab-count', text: String(tab.count) }) : null)))
}

// A square icon button used in toolbars and beside titles.
export function iconButton(name: IconName, label: string, options: { href?: string, pressed?: boolean, primary?: boolean, count?: number } = {}): HTMLElement {
  const attributes = {
    class: `icon-button${options.primary ? ' icon-button--primary' : ''}`,
    'aria-label': label,
    title: label,
    'aria-pressed': options.pressed === undefined ? null : String(options.pressed),
    'data-count': options.count ? String(options.count) : null
  }
  return options.href
    ? el('a', { ...attributes, href: options.href }, icon(ICONS[name], 18))
    : el('button', { ...attributes, type: 'button' }, icon(ICONS[name], 18))
}

export function sectionTitle(text: string, id?: string, ...trailing: Array<HTMLElement | null>): HTMLElement {
  return el('div', { class: 'section-title' }, el('h2', { id, text }), ...trailing)
}
