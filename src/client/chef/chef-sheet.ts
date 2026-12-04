import { importJson } from '../inbox/api.js'
import { el, icon } from '../shared/dom.js'
import { ApiError } from '../shared/http.js'
import { ICONS } from '../shared/icons.js'
import { openSheet } from '../shared/sheet.js'
import { askChef, type ChefRecipe } from './api.js'

// One turn as kept in the browser: a chef turn may carry a recipe to save,
// and the inbox item it was saved as.
interface Turn {
  role: 'user' | 'assistant'
  content: string
  recipe?: ChefRecipe | null
  savedId?: number
}

const STORE = 'platai-chef-chat'
const KITCHEN = 'platai-chef-kitchen'
const NOT_RECIPES = new Set(['new', 'add', 'inbox'])
const STARTERS = ['What can I make with my pantry?', 'A quick dinner idea for tonight', 'Plan three easy dinners for this week']

// The conversation lasts until "New chat" or the app is closed.
function loadTurns(): Turn[] {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(STORE) ?? '[]')
    return Array.isArray(value) ? value as Turn[] : []
  } catch {
    return []
  }
}

function saveTurns(turns: Turn[]): void {
  try {
    sessionStorage.setItem(STORE, JSON.stringify(turns))
  } catch {
    // Storage full or blocked: the chat still works while the sheet is open.
  }
}

// The recipe open behind the sheet, if any: /recipes/:slug.
function openRecipe(): { slug: string, name: string } | null {
  const match = /^\/recipes\/([^/]+)$/.exec(window.location.pathname)
  if (!match || NOT_RECIPES.has(match[1])) return null
  return { slug: decodeURIComponent(match[1]), name: document.title.replace(/ - Platai$/, '') }
}

function minutes(duration: unknown): string | null {
  const match = typeof duration === 'string' ? /^PT(?:(\d+)H)?(?:(\d+)M)?$/i.exec(duration) : null
  if (!match) return null
  const total = Number(match[1] ?? 0) * 60 + Number(match[2] ?? 0)
  return total ? `${total} min` : null
}

// Plain text in paragraphs; never parsed as HTML.
function replyText(content: string): HTMLElement {
  return el('div', { class: 'chef-text' }, ...content.split(/\n{2,}/).map((part) => el('p', { text: part })))
}

function avatar(size: number, extra = ''): HTMLElement {
  return el('span', { class: `chef-avatar${extra}` }, icon(ICONS.chef, size))
}

export function openChef(): void {
  const turns = loadTurns()
  const recipePage = openRecipe()
  let useKitchen = localStorage.getItem(KITCHEN) !== 'off'
  let busy = false
  let failure = ''

  const log = el('div', { class: 'chef-log', 'aria-live': 'polite' })
  const input = el('textarea', { class: 'input chef-input', rows: 1, maxlength: 4000, placeholder: 'Ask Chef', 'aria-label': 'Message to Chef', enterkeyhint: 'send' })
  const send = el('button', { type: 'submit', class: 'button button--accent chef-send', 'aria-label': 'Send' }, icon(ICONS.send, 20))
  const form = el('form', { class: 'chef-form' }, input, send)
  const kitchen = el('input', { type: 'checkbox', checked: useKitchen })
  const fresh = el('button', { type: 'button', class: 'button button--small button--quiet chef-new', text: 'New chat' })
  const options = el('div', { class: 'chef-options' },
    el('label', { class: 'check chef-kitchen' }, kitchen, el('span', { text: 'Use my kitchen' })), fresh)
  const sheet = openSheet({ title: 'Chef', content: log, footer: [el('div', { class: 'chef-footer' }, form, options)] })
  sheet.classList.add('sheet--chef')

  function contextNote(): HTMLElement {
    const text = !useKitchen
      ? 'Chef sees only this conversation.'
      : recipePage
        ? `Chef sees ${recipePage.name}, your pantry, recipe names and this week's plan.`
        : "Chef sees your pantry, recipe names and this week's plan."
    return el('p', { class: 'chef-context', text })
  }

  function saveButton(turn: Turn, recipe: ChefRecipe, problem: HTMLElement): HTMLElement {
    if (turn.savedId) return el('a', { class: 'button button--small', href: `/recipes/inbox/${turn.savedId}`, text: 'Open in inbox' })
    const button = el('button', { type: 'button', class: 'button button--small button--accent' }, icon(ICONS.inbox, 16), 'Save to inbox')
    button.addEventListener('click', async () => {
      button.disabled = true
      try {
        const [item] = await importJson(JSON.stringify(recipe))
        turn.savedId = item.id
        saveTurns(turns)
        draw()
        document.dispatchEvent(new CustomEvent('platai:refresh-badges'))
      } catch (error) {
        problem.hidden = false
        problem.textContent = error instanceof ApiError ? error.message : 'It could not be saved.'
        button.disabled = false
      }
    })
    return button
  }

  function recipeCard(turn: Turn, recipe: ChefRecipe): HTMLElement {
    const facts = [recipe.recipeYield, minutes(recipe.totalTime), recipe.recipeIngredient ? `${recipe.recipeIngredient.length} ingredients` : null].filter(Boolean).join(' · ')
    const problem = el('p', { class: 'message message--error', hidden: true })
    return el('div', { class: 'chef-recipe' },
      el('p', { class: 'chef-recipe-name', text: recipe.name }),
      facts ? el('p', { class: 'chef-recipe-facts', text: facts }) : '',
      recipe.recipeIngredient?.length ? el('ul', { class: 'chef-recipe-list' }, ...recipe.recipeIngredient.slice(0, 40).map((line) => el('li', { text: String(line) }))) : '',
      el('div', { class: 'chef-recipe-actions' }, saveButton(turn, recipe, problem)),
      problem)
  }

  function welcome(): HTMLElement {
    const ideas = recipePage ? [`How can I make ${recipePage.name} lighter?`, ...STARTERS.slice(0, 2)] : STARTERS
    return el('div', { class: 'chef-welcome' },
      avatar(36, ' chef-avatar--large'),
      el('p', { text: 'Ask me what to cook, how to swap an ingredient, or for a new recipe. A recipe I write can go to your inbox to review.' }),
      el('div', { class: 'chef-starters' }, ...ideas.map((text) => {
        const chip = el('button', { type: 'button', class: 'chip chef-starter', text })
        chip.addEventListener('click', () => void ask(text))
        return chip
      })))
  }

  function draw(): void {
    const items: HTMLElement[] = [contextNote()]
    if (!turns.length && !busy) items.push(welcome())
    for (const turn of turns) {
      items.push(turn.role === 'user'
        ? el('div', { class: 'chef-turn chef-turn--user' }, replyText(turn.content))
        : el('div', { class: 'chef-turn chef-turn--chef' }, avatar(18),
          el('div', { class: 'chef-bubble' }, replyText(turn.content), turn.recipe ? recipeCard(turn, turn.recipe) : '')))
    }
    if (busy) {
      items.push(el('div', { class: 'chef-turn chef-turn--chef' }, avatar(18),
        el('div', { class: 'chef-bubble chef-thinking', role: 'img', 'aria-label': 'Chef is thinking' }, el('span'), el('span'), el('span'))))
    }
    if (failure) items.push(el('p', { class: 'message message--error', text: failure }))
    log.replaceChildren(...items)
    send.disabled = busy
    fresh.disabled = busy || !turns.length
    const scroller = log.parentElement
    if (scroller) scroller.scrollTop = scroller.scrollHeight
  }

  function fit(): void {
    input.style.height = 'auto'
    input.style.height = `${Math.min(input.scrollHeight, 140)}px`
  }

  async function ask(text: string): Promise<void> {
    const content = text.trim()
    if (!content || busy) return
    turns.push({ role: 'user', content })
    busy = true
    failure = ''
    input.value = ''
    fit()
    draw()
    try {
      const answer = await askChef(turns.map((turn) => ({ role: turn.role, content: turn.content })), useKitchen, recipePage?.slug ?? null)
      turns.push({ role: 'assistant', content: answer.reply, recipe: answer.recipe })
      saveTurns(turns)
    } catch (problem) {
      // The question goes back in the box to try again.
      turns.pop()
      input.value = content
      fit()
      failure = problem instanceof ApiError ? problem.message : 'Chef could not be reached.'
    }
    busy = false
    draw()
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault()
    void ask(input.value)
  })
  input.addEventListener('input', fit)
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault()
      void ask(input.value)
    }
  })
  kitchen.addEventListener('change', () => {
    useKitchen = kitchen.checked
    localStorage.setItem(KITCHEN, useKitchen ? 'on' : 'off')
    draw()
  })
  fresh.addEventListener('click', () => {
    turns.length = 0
    failure = ''
    sessionStorage.removeItem(STORE)
    draw()
    input.focus()
  })
  draw()
}

// The floating chef button, on every page while AI is available.
export function mountChefButton(): void {
  const button = el('button', { type: 'button', class: 'chef-fab', 'aria-label': 'Ask Chef' }, icon(ICONS.chef, 30))
  button.addEventListener('click', openChef)
  document.body.append(button)
}
