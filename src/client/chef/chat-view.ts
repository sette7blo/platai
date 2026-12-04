import { el, icon } from '../shared/dom.js'
import { ICONS } from '../shared/icons.js'
import { askChef, recipeAsText } from './api.js'
import { avatar, errorMessage, errorText, plainText, working, type Chef, type Turn } from './context.js'
import { recipeCard } from './recipe-card.js'

const STORE = 'platai-chef-chat'
const MAX_MESSAGE = 4000

// The conversation lasts until "New chat" or the app is closed.
export function loadTurns(): Turn[] {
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

// A chef turn with a recipe carries the recipe's text, so follow-up
// questions are about the recipe that was shown.
function forApi(turn: Turn): { role: Turn['role'], content: string } {
  const content = turn.recipe ? `${turn.content}\n\n${recipeAsText(turn.recipe)}` : turn.content
  return { role: turn.role, content: content.slice(0, MAX_MESSAGE) }
}

// `seed` starts a new conversation, such as one about a recipe card.
export function showChat(chef: Chef, seed?: Turn[]): void {
  const turns = seed ? [...seed] : loadTurns()
  if (seed) saveTurns(turns)
  let busy = false
  let failure = ''

  const log = el('div', { class: 'chef-log', 'aria-live': 'polite' })
  const input = el('textarea', { class: 'input chef-input', rows: 1, maxlength: MAX_MESSAGE, placeholder: 'Ask Chef', 'aria-label': 'Message to Chef', enterkeyhint: 'send' })
  const send = el('button', { type: 'submit', class: 'button button--accent chef-send', 'aria-label': 'Send' }, icon(ICONS.send, 20))
  const form = el('form', { class: 'chef-form' }, input, send)
  const fresh = el('button', { type: 'button', class: 'button button--small button--quiet chef-new', text: 'New chat' })
  const footer = el('div', { class: 'chef-footer' }, form, el('div', { class: 'chef-options' },
    el('p', { class: 'chef-context', text: chef.useKitchen() ? (chef.recipePage ? `Chef sees ${chef.recipePage.name} and your kitchen.` : 'Chef sees your kitchen.') : 'Chef sees only this conversation.' }),
    fresh))

  function draw(): void {
    const items: HTMLElement[] = []
    if (!turns.length && !busy) {
      items.push(el('p', { class: 'chef-hint', text: 'Ask anything about cooking: how long to rest a steak, what to serve with a curry, how to fix a sauce that split.' }))
    }
    for (const turn of turns) {
      items.push(turn.role === 'user'
        ? el('div', { class: 'chef-turn chef-turn--user' }, plainText(turn.content))
        : el('div', { class: 'chef-turn chef-turn--chef' }, avatar(18),
          el('div', { class: 'chef-bubble' }, plainText(turn.content))))
      if (turn.role === 'assistant' && turn.recipe) items.push(recipeCard(chef, { recipe: turn.recipe }))
    }
    if (busy) items.push(working('Chef is thinking...'))
    if (failure) items.push(errorMessage(failure))
    log.replaceChildren(...items)
    send.disabled = busy
    fresh.disabled = busy || !turns.length
    const scroller = log.closest('.sheet-content')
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
      const answer = await askChef(turns.map(forApi), chef.useKitchen(), chef.recipePage?.slug ?? null)
      turns.push({ role: 'assistant', content: answer.reply, recipe: answer.recipe })
      saveTurns(turns)
    } catch (problem) {
      // The question goes back in the box to try again.
      turns.pop()
      input.value = content
      fit()
      failure = errorText(problem, 'Chef could not be reached.')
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
  fresh.addEventListener('click', () => {
    turns.length = 0
    failure = ''
    sessionStorage.removeItem(STORE)
    draw()
    input.focus()
  })
  chef.show({ title: 'Ask a question', body: log, footer })
  draw()
}
