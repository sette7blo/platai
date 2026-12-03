import { el } from './dom.js'

export interface StateAction {
  label: string
  href?: string
  onClick?: () => void
  primary?: boolean
}

function actionNode(action: StateAction): HTMLElement {
  const className = `button${action.primary === false ? '' : ' button--primary'}`
  if (action.href) return el('a', { class: className, href: action.href, text: action.label })
  const button = el('button', { type: 'button', class: className, text: action.label })
  if (action.onClick) button.addEventListener('click', action.onClick)
  return button
}

// An empty or not-yet-built state: eyebrow, title, one line, an action.
export function pageEmpty(options: { eyebrow?: string, title: string, description?: string, action?: StateAction, secondary?: StateAction, compact?: boolean }): HTMLElement {
  return el('section', { class: `page-state${options.compact ? ' page-state--compact' : ''}` },
    options.eyebrow ? el('p', { class: 'eyebrow', text: options.eyebrow }) : null,
    el('p', { class: 'page-state-title', text: options.title }),
    options.description ? el('p', { class: 'page-state-copy', text: options.description }) : null,
    options.action || options.secondary ? el('div', { class: 'row' },
      options.action ? actionNode(options.action) : null,
      options.secondary ? actionNode({ ...options.secondary, primary: false }) : null) : null)
}

export function pageError(message: string, onRetry?: () => void): HTMLElement {
  const section = el('section', { class: 'page-state page-state--error', role: 'alert' },
    el('p', { class: 'eyebrow', text: 'Something went wrong' }),
    el('p', { class: 'page-state-title', text: message }))
  if (onRetry) section.append(el('div', { class: 'row' }, actionNode({ label: 'Try again', onClick: onRetry })))
  return section
}

// One placeholder block; screens compose them into the shape of their layout.
export function skeleton(options: { height?: number, width?: string, aspect?: string, radius?: 'sm' | 'md' | 'lg' | 'pill' } = {}): HTMLElement {
  const block = el('div', { class: `skeleton skeleton--${options.radius ?? 'lg'}`, 'aria-hidden': 'true' })
  if (options.height) block.style.height = `${options.height}px`
  if (options.width) block.style.width = options.width
  if (options.aspect) block.style.aspectRatio = options.aspect
  return block
}

export function loadingRegion(label: string, className: string, ...children: HTMLElement[]): HTMLElement {
  return el('div', { class: className, 'aria-busy': 'true' }, el('p', { class: 'visually-hidden', role: 'status', text: label }), ...children)
}
