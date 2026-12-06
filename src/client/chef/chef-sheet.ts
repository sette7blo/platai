import type { Capabilities } from '../app/capabilities.js'
import { el, icon } from '../shared/dom.js'
import { ICONS } from '../shared/icons.js'
import { openSheet } from '../shared/sheet.js'
import { showChangeForm } from './change-view.js'
import { loadTurns, showChat } from './chat-view.js'
import { avatar, type Chef, type ChefScreen } from './context.js'
import { showCreateForm } from './create-view.js'
import { nextTucked } from './fab-scroll.js'
import { showIdeas } from './ideas-view.js'
import { loadPlan } from './plan-store.js'
import { openPlan } from './plan-view.js'

const KITCHEN = 'platai-chef-kitchen'
const NOT_RECIPES = new Set(['new', 'add'])

// The recipe open behind the sheet, if any: /recipes/:slug.
function openRecipe(): { slug: string, name: string } | null {
  const match = /^\/recipes\/([^/]+)$/.exec(window.location.pathname)
  if (!match || NOT_RECIPES.has(match[1])) return null
  return { slug: decodeURIComponent(match[1]), name: document.title.replace(/ - Platai$/, '') }
}

function choice(iconPaths: readonly string[], title: string, text: string, onPick: () => void, disabled = false): HTMLElement {
  const button = el('button', { type: 'button', class: 'chef-choice', disabled },
    el('span', { class: 'chef-choice-icon' }, icon(iconPaths, 22)),
    el('span', { class: 'chef-choice-text' }, el('strong', { text: title }), el('span', { text })))
  button.addEventListener('click', onPick)
  return button
}

// `first` opens a view straight away, over the choices (Back returns to them).
export function openChef(capabilities: Capabilities, first?: (chef: Chef) => void): void {
  const history: ChefScreen[] = []
  const heading = el('div', { class: 'chef-nav' })
  const view = el('div', { class: 'chef-view' })
  const footerSlot = el('div', { class: 'chef-footer-slot' })
  const sheet = openSheet({ title: 'Chef', content: el('div', {}, heading, view), footer: [footerSlot] })
  sheet.classList.add('sheet--chef')

  const chef: Chef = {
    capabilities,
    recipePage: openRecipe(),
    useKitchen: () => localStorage.getItem(KITCHEN) !== 'off',
    setKitchen: (on) => localStorage.setItem(KITCHEN, on ? 'on' : 'off'),
    show: (screen) => {
      history.push(screen)
      draw()
    },
    back: () => {
      history.pop()
      if (!history.length) start()
      else draw()
    },
    openChat: (seed) => showChat(chef, seed),
    // Pages are drawn by the shell, which follows history changes.
    navigate: (url) => {
      sheet.close()
      window.history.pushState(null, '', url)
      window.dispatchEvent(new PopStateEvent('popstate'))
    }
  }

  function draw(): void {
    const screen = history.at(-1)
    if (!screen) return
    if (history.length > 1) {
      const back = el('button', { type: 'button', class: 'button button--small button--quiet chef-back' }, icon(ICONS.back, 16), 'Back')
      back.addEventListener('click', chef.back)
      heading.replaceChildren(back, el('h3', { class: 'chef-nav-title', text: screen.title }))
    } else {
      heading.replaceChildren()
    }
    view.replaceChildren(screen.body)
    footerSlot.replaceChildren(screen.footer ?? '')
    sheet.querySelector('.sheet-content')?.scrollTo(0, 0)
  }

  function start(): void {
    history.length = 0
    const kitchen = el('input', { type: 'checkbox', checked: chef.useKitchen() })
    const ideasHint = 'Turn on Use my kitchen: ideas come from your pantry.'
    const chatting = loadTurns().length > 0
    const body = el('div', { class: 'chef-start' },
      el('div', { class: 'chef-welcome' },
        avatar(32, ' chef-avatar--large'),
        el('p', { text: chef.recipePage ? `What shall we do? You are on ${chef.recipePage.name}.` : 'What shall we cook?' })),
      el('div', { class: 'chef-choices' },
        choice(ICONS.sparkle, 'Create a recipe', 'Tell Chef what you feel like; get a full recipe', () => showCreateForm(chef)),
        choice(ICONS.pantry, 'What can I cook now?', chef.useKitchen() ? 'Three ideas from your pantry and recipes' : ideasHint, () => showIdeas(chef), !chef.useKitchen()),
        choice(ICONS.plan, 'Plan my meals', loadPlan() ? 'Continue your meal plan' : 'Pick days and meals; Chef plans them from your recipes', () => openPlan(chef)),
        choice(ICONS.edit, 'Change a recipe', chef.recipePage ? `Vegetarian, lighter, halved, Instant Pot: ${chef.recipePage.name}` : 'Vegetarian, lighter, halved, Instant Pot', () => showChangeForm(chef)),
        choice(ICONS.chef, 'Ask a question', chatting ? 'Continue your conversation' : 'Techniques, swaps, timing, pairings', () => showChat(chef))),
      el('label', { class: 'check chef-kitchen' }, kitchen, el('span', {},
        el('strong', { text: 'Use my kitchen' }),
        el('span', { class: 'field-hint', text: chef.recipePage ? `Chef sees your pantry, recipe names, this week's plan and ${chef.recipePage.name}.` : "Chef sees your pantry, recipe names and this week's plan." }))))
    kitchen.addEventListener('change', () => {
      chef.setKitchen(kitchen.checked)
      start()
    })
    chef.show({ title: 'Chef', body })
  }

  start()
  if (first) first(chef)
}

// The floating chef button, on every page while AI is available.
export function mountChefButton(capabilities: Capabilities): void {
  const button = el('button', { type: 'button', class: 'chef-fab', 'aria-label': 'Ask Chef' }, icon(ICONS.chef, 30))
  button.addEventListener('click', () => openChef(capabilities))
  document.body.append(button)
  tuckOnScroll(button)
}

// On phones the button slides behind the bottom bar while reading down the
// page, so it does not sit on top of content, and returns on scrolling up.
function tuckOnScroll(button: HTMLButtonElement): void {
  const phone = window.matchMedia('(max-width: 719px)')
  // Clamped, so the bounce past either end on iOS does not count as a move.
  const scrollY = (): number => Math.max(0, Math.min(window.scrollY, document.documentElement.scrollHeight - window.innerHeight))
  let tucked = false
  let lastY = scrollY()
  let queued = false
  const set = (value: boolean): void => {
    if (value === tucked) return
    tucked = value
    button.classList.toggle('chef-fab--tucked', tucked)
    button.tabIndex = tucked ? -1 : 0
  }
  document.addEventListener('scroll', () => {
    if (queued) return
    queued = true
    requestAnimationFrame(() => {
      queued = false
      const y = scrollY()
      set(phone.matches && nextTucked(tucked, lastY, y))
      lastY = y
    })
  }, { passive: true })
  phone.addEventListener('change', () => { if (!phone.matches) set(false) })
}
