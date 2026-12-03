import type { PageContext } from '../app/pages.js'
import { el, icon } from '../shared/dom.js'
import { ApiError } from '../shared/http.js'
import { ICONS } from '../shared/icons.js'
import { pageEmpty, pageError } from '../shared/page-states.js'
import { getRecipe, getUnitSystem, type Recipe } from './api.js'
import { cookSteps, readServings, readStep, stepQuery, swipeDirection } from './cook-steps.js'
import { groupItems } from './groups.js'
import { ingredientItem } from './ingredient-item.js'
import { scaleFactor, scaleLine } from './scaling.js'
import type { UnitSystem } from './units-table.js'

// Keeps the screen on while cooking. Where the Wake Lock API is missing or
// refused, cook mode works the same without it.
function keepAwake(): () => void {
  let lock: WakeLockSentinel | null = null
  let active = true
  const request = async (): Promise<void> => {
    if (!active || !('wakeLock' in navigator) || document.visibilityState !== 'visible') return
    try {
      lock = await navigator.wakeLock.request('screen')
      if (!active) void lock.release()
    } catch {
      lock = null
    }
  }
  const onVisible = (): void => { if (document.visibilityState === 'visible') void request() }
  document.addEventListener('visibilitychange', onVisible)
  void request()
  return () => {
    active = false
    document.removeEventListener('visibilitychange', onVisible)
    void lock?.release().catch(() => undefined)
  }
}

function ingredientsPanel(recipe: Recipe, servings: number, system: UnitSystem): HTMLElement {
  const factor = scaleFactor(recipe.servings, servings)
  const lines = recipe.ingredients.map((line) => scaleLine(line, factor))
  if (!lines.length) return el('p', { class: 'muted', text: 'This recipe has no ingredients.' })
  // Ticks help keep track while cooking; they are not saved.
  return el('div', { class: 'cook-ingredients' }, ...groupItems(lines).map(({ group, items }) =>
    el('div', {},
      group ? el('h3', { class: 'recipe-group', text: group }) : null,
      el('ul', { class: 'ingredients' }, ...items.map((line) => {
        const item = ingredientItem(line, system)
        item.classList.add('cook-ingredient')
        item.setAttribute('role', 'checkbox')
        item.setAttribute('aria-checked', 'false')
        item.tabIndex = 0
        const toggle = (): void => item.setAttribute('aria-checked', String(item.getAttribute('aria-checked') !== 'true'))
        item.addEventListener('click', toggle)
        item.addEventListener('keydown', (event) => {
          if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); toggle() }
        })
        return item
      })))))
}

function mount(main: HTMLElement, context: PageContext, recipe: Recipe, system: UnitSystem): () => void {
  const steps = cookSteps(recipe.steps)
  const servings = readServings(context.query.get('servings'), recipe.servings)
  const recipeHref = `/recipes/${encodeURIComponent(recipe.slug)}`
  let current = readStep(context.query.get('step'), steps.length)
  let showIngredients = steps.length === 0

  const close = el('a', { class: 'icon-button', href: recipeHref, 'aria-label': 'Leave cook mode', title: 'Leave cook mode' }, icon(ICONS.close, 20))
  const ingredientsToggle = el('button', { type: 'button', class: 'button button--small', 'aria-expanded': 'false' }, icon(ICONS.servings, 16), 'Ingredients')
  const counter = el('p', { class: 'cook-counter', 'aria-live': 'polite' })
  const group = el('p', { class: 'cook-group' })
  const text = el('p', { class: 'cook-text' })
  const panel = el('section', { class: 'cook-panel', 'aria-label': 'Ingredients' },
    el('p', { class: 'cook-panel-servings', text: `For ${Number(servings.toFixed(2))} serving${servings === 1 ? '' : 's'}` }),
    ingredientsPanel(recipe, servings, system))
  const previous = el('button', { type: 'button', class: 'button cook-nav-button' }, icon(ICONS.back, 20), 'Back')
  const next = el('button', { type: 'button', class: 'button button--primary cook-nav-button' })
  const stage = el('div', { class: 'cook-stage' }, counter, group, text)

  const show = (): void => {
    panel.hidden = !showIngredients
    stage.hidden = showIngredients && steps.length === 0
    ingredientsToggle.setAttribute('aria-expanded', String(showIngredients))
    if (!steps.length) {
      counter.textContent = 'No steps'
      text.textContent = 'This recipe has no steps yet. The ingredients are below.'
      stage.hidden = false
      previous.hidden = true
      next.hidden = true
      return
    }
    const step = steps[current - 1]
    counter.textContent = `Step ${current} of ${steps.length}`
    group.textContent = step.group ?? ''
    group.hidden = !step.group
    text.textContent = step.text
    previous.disabled = current === 1
    const last = current === steps.length
    next.replaceChildren(last ? 'Done' : 'Next', icon(last ? ICONS.check : ICONS.chevronRight, 20))
  }

  const go = (step: number): void => {
    const target = Math.min(steps.length, Math.max(1, step))
    if (target === current) return
    current = target
    // The step lives in the URL without re-rendering the page.
    history.replaceState(null, '', `${location.pathname}${stepQuery(new URLSearchParams(location.search), current)}`)
    show()
  }

  previous.addEventListener('click', () => go(current - 1))
  next.addEventListener('click', () => {
    if (current === steps.length) context.navigate(recipeHref)
    else go(current + 1)
  })
  ingredientsToggle.addEventListener('click', () => { showIngredients = !showIngredients; show() })

  let start: { x: number, y: number } | null = null
  stage.addEventListener('touchstart', (event) => {
    const touch = event.touches[0]
    start = touch ? { x: touch.clientX, y: touch.clientY } : null
  }, { passive: true })
  stage.addEventListener('touchend', (event) => {
    const touch = event.changedTouches[0]
    if (!start || !touch) return
    const direction = swipeDirection(touch.clientX - start.x, touch.clientY - start.y)
    start = null
    if (direction) go(current + direction)
  })

  const onKey = (event: KeyboardEvent): void => {
    if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select')) return
    if (event.key === 'ArrowRight') go(current + 1)
    else if (event.key === 'ArrowLeft') go(current - 1)
    else if (event.key === 'Escape') context.navigate(recipeHref)
  }
  document.addEventListener('keydown', onKey)

  context.setTitle(`Cooking ${recipe.name}`)
  context.setBack({ href: recipeHref, label: recipe.name })
  main.append(el('div', { class: 'cook-mode' },
    el('header', { class: 'cook-header' },
      el('p', { class: 'cook-title', text: recipe.name }),
      el('div', { class: 'row' }, ingredientsToggle, close)),
    el('div', { class: 'cook-body' }, stage, panel),
    el('footer', { class: 'cook-footer' }, previous, next)))
  show()

  const release = keepAwake()
  document.documentElement.classList.add('cooking')
  return () => {
    release()
    document.removeEventListener('keydown', onKey)
    document.documentElement.classList.remove('cooking')
  }
}

export function renderCookMode(main: HTMLElement, context: PageContext): () => void {
  let cleanup: (() => void) | null = null
  let left = false
  const recipeHref = `/recipes/${encodeURIComponent(context.params.slug)}`
  context.setBack({ href: recipeHref, label: 'Recipe' })
  Promise.all([getRecipe(context.params.slug), getUnitSystem()]).then(([recipe, system]) => {
    if (left) return
    cleanup = mount(main, context, recipe, system)
  }, (error) => {
    if (left) return
    const missing = error instanceof ApiError && error.status === 404
    main.replaceChildren(missing
      ? pageEmpty({ title: 'This recipe is not here', description: 'It may have been deleted.', action: { label: 'Back to recipes', href: '/recipes' } })
      : pageError(error instanceof ApiError ? error.message : 'The recipe could not be loaded.', () => context.navigate(context.path, { replace: true })))
  })
  return () => {
    left = true
    cleanup?.()
  }
}
