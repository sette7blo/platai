import type { PageContext } from '../app/pages.js'
import { append, el, icon } from '../shared/dom.js'
import { ApiError } from '../shared/http.js'
import { deleteRecipe, getRecipe, getUnitSystem, updateRecipe, type IngredientLine, type Recipe, type Step } from './api.js'
import { categoryLabel } from './library-page.js'
import { formatMinutes } from './library-filters.js'
import { formatAmount } from './quantity-format.js'
import { scaleFactor, scaleLine, stepServings } from './scaling.js'
import type { UnitSystem } from './units-table.js'

const STAR = ['M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z']

// Consecutive items with the same group are shown under one heading.
export function groupItems<T extends { group: string | null }>(items: T[]): Array<{ group: string | null, items: T[] }> {
  const groups: Array<{ group: string | null, items: T[] }> = []
  for (const item of items) {
    const last = groups.at(-1)
    if (last && last.group === item.group) last.items.push(item)
    else groups.push({ group: item.group, items: [item] })
  }
  return groups
}

// "2 cups  flour, sifted  optional"; a line without a food is a free note.
function ingredientItem(line: IngredientLine, system: UnitSystem): HTMLElement {
  const amount = formatAmount(line.quantity, line.quantityMax, line.unit, system)
  const counted = !line.unit && (line.quantityMax ?? line.quantity ?? 0) > 1
  const food = counted ? line.foodPlural ?? line.food : line.food
  const text = food
    ? [food, line.note ? el('span', { class: 'muted', text: `, ${line.note}` }) : null]
    : [line.note ?? line.original ?? '']
  return el('li', { class: 'ingredient' },
    amount ? el('span', { class: 'ingredient-amount', text: amount }) : null,
    el('span', { class: 'ingredient-food' },
      ...text,
      line.optional ? el('span', { class: 'ingredient-optional', text: 'optional' }) : null))
}

function ingredientsList(recipe: Recipe, servings: number, system: UnitSystem): HTMLElement {
  const factor = scaleFactor(recipe.servings, servings)
  const lines = recipe.ingredients.map((line) => scaleLine(line, factor))
  if (!lines.length) return el('p', { class: 'muted', text: 'No ingredients.' })
  return el('div', { class: 'stack' }, ...groupItems(lines).map(({ group, items }) =>
    el('div', {},
      group ? el('h3', { class: 'recipe-group', text: group }) : null,
      el('ul', { class: 'ingredients' }, ...items.map((line) => ingredientItem(line, system))))))
}

function stepsList(steps: Step[]): HTMLElement {
  if (!steps.length) return el('p', { class: 'muted', text: 'No steps.' })
  let number = 0
  return el('div', { class: 'stack' }, ...groupItems(steps).map(({ group, items }) =>
    el('div', {},
      group ? el('h3', { class: 'recipe-group', text: group }) : null,
      el('ol', { class: 'steps', start: number + 1 }, ...items.map((step) => {
        number++
        return el('li', { class: 'step', text: step.text })
      })))))
}

function safeSourceLink(recipe: Recipe): HTMLElement | null {
  if (!recipe.sourceUrl) return null
  let url: URL
  try {
    url = new URL(recipe.sourceUrl)
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  return el('p', { class: 'muted' }, 'From ',
    el('a', { href: url.href, target: '_blank', rel: 'noopener noreferrer', text: recipe.sourceName || url.hostname }))
}

function render(main: HTMLElement, context: PageContext, initial: Recipe, system: UnitSystem): void {
  let recipe = initial
  let servings = recipe.servings
  context.setTitle(recipe.name)
  const error = el('div', { role: 'status' })

  const ingredients = el('div')
  const servingsValue = el('output', { class: 'servings-value', 'aria-live': 'polite' })
  const less = el('button', { type: 'button', class: 'button button--icon', 'aria-label': 'Fewer servings', text: '−' })
  const more = el('button', { type: 'button', class: 'button button--icon', 'aria-label': 'More servings', text: '+' })
  const reset = el('button', { type: 'button', class: 'button button--small button--quiet', text: 'Reset' })

  function renderIngredients(): void {
    servingsValue.textContent = `${Number(servings.toFixed(2))} serving${servings === 1 ? '' : 's'}`
    reset.hidden = servings === recipe.servings
    ingredients.replaceChildren(ingredientsList(recipe, servings, system))
  }
  less.addEventListener('click', () => { servings = stepServings(servings, -1); renderIngredients() })
  more.addEventListener('click', () => { servings = stepServings(servings, 1); renderIngredients() })
  reset.addEventListener('click', () => { servings = recipe.servings; renderIngredients() })

  function showError(problem: unknown): void {
    error.replaceChildren(el('p', { class: 'message message--error', text: problem instanceof ApiError ? problem.message : 'Something went wrong.' }))
  }

  const favourite = el('button', { type: 'button', class: 'button button--icon recipe-favourite', 'aria-pressed': String(recipe.favourite), 'aria-label': 'Favourite' }, icon(STAR, 22))
  favourite.addEventListener('click', async () => {
    try {
      recipe = await updateRecipe(recipe.slug, { favourite: !recipe.favourite })
      favourite.setAttribute('aria-pressed', String(recipe.favourite))
    } catch (problem) {
      showError(problem)
    }
  })

  const archive = el('button', { type: 'button', class: 'button', text: recipe.archived ? 'Unarchive' : 'Archive' })
  archive.addEventListener('click', async () => {
    if (!recipe.archived && !window.confirm(`Archive "${recipe.name}"? It is hidden from the library and from planning, and kept for history.`)) return
    try {
      recipe = await updateRecipe(recipe.slug, { archived: !recipe.archived })
      main.replaceChildren()
      render(main, context, recipe, system)
    } catch (problem) {
      showError(problem)
    }
  })

  const remove = el('button', { type: 'button', class: 'button button--danger', text: 'Delete' })
  remove.addEventListener('click', async () => {
    if (!window.confirm(`Delete "${recipe.name}" for good? This cannot be undone. Archiving keeps it out of sight instead.`)) return
    try {
      await deleteRecipe(recipe.slug)
      context.navigate('/recipes', { replace: true })
    } catch (problem) {
      showError(problem)
    }
  })

  const times = [
    recipe.prepMinutes !== null ? ['Prep', formatMinutes(recipe.prepMinutes)] : null,
    recipe.cookMinutes !== null ? ['Cook', formatMinutes(recipe.cookMinutes)] : null,
    recipe.totalMinutes !== null ? ['Total', formatMinutes(recipe.totalMinutes)] : null
  ].filter((item): item is string[] => item !== null)

  append(main,
    el('p', { class: 'recipe-back' }, el('a', { href: '/recipes', text: 'Recipes' })),
    recipe.archived ? el('p', { class: 'message message--warning', text: 'This recipe is archived: hidden from the library and from planning.' }) : null,
    el('article', { class: 'recipe' },
      recipe.image ? el('img', { class: 'recipe-image', src: recipe.image, alt: '' }) : null,
      el('header', { class: 'recipe-header' },
        el('div', { class: 'recipe-title-row' }, el('h1', { text: recipe.name }), favourite),
        el('p', { class: 'recipe-meta muted' },
          [categoryLabel(recipe.category), recipe.cuisine, recipe.yieldText, recipe.rating ? `${recipe.rating}/5` : null].filter(Boolean).join(' · ')),
        recipe.description ? el('p', { class: 'recipe-description', text: recipe.description }) : null,
        times.length ? el('dl', { class: 'recipe-times' }, ...times.flatMap(([label, value]) => [el('dt', { text: label }), el('dd', { text: value })])) : null,
        recipe.tags.length ? el('p', { class: 'row' }, ...recipe.tags.map((tag) => el('a', { class: 'chip', href: `/recipes?tag=${encodeURIComponent(tag)}`, text: `#${tag}` }))) : null,
        safeSourceLink(recipe)),
      error,
      el('div', { class: 'recipe-columns' },
        el('section', { class: 'card stack recipe-ingredients', 'aria-labelledby': 'recipe-ingredients' },
          el('div', { class: 'recipe-section-head' },
            el('h2', { id: 'recipe-ingredients', text: 'Ingredients' }),
            el('div', { class: 'servings' }, less, servingsValue, more, reset)),
          ingredients),
        el('section', { class: 'card stack', 'aria-labelledby': 'recipe-steps' },
          el('h2', { id: 'recipe-steps', text: 'Steps' }),
          stepsList(recipe.steps))),
      recipe.notes ? el('section', { class: 'card stack', 'aria-labelledby': 'recipe-notes' },
        el('h2', { id: 'recipe-notes', text: 'Notes' }),
        el('p', { class: 'recipe-notes', text: recipe.notes })) : null,
      el('div', { class: 'row recipe-actions' },
        el('a', { class: 'button button--primary', href: `/recipes/${recipe.slug}/edit`, text: 'Edit' }),
        el('a', { class: 'button', href: `/api/recipes/${recipe.slug}/export`, download: `${recipe.slug}.json`, text: 'Export JSON' }),
        archive,
        remove)))
  renderIngredients()
}

export function renderRecipePage(main: HTMLElement, context: PageContext): void {
  const slug = context.params.slug
  main.append(el('p', { class: 'muted', text: 'Loading recipe...' }))
  Promise.all([getRecipe(slug), getUnitSystem()]).then(([recipe, system]) => {
    main.replaceChildren()
    render(main, context, recipe, system)
  }, (error) => {
    const missing = error instanceof ApiError && error.status === 404
    context.setTitle(missing ? 'Recipe not found' : 'Recipe')
    main.replaceChildren(
      el('h1', { text: missing ? 'Recipe not found' : 'Recipe' }),
      el('p', { class: missing ? 'muted' : 'message message--error', text: missing ? 'It may have been deleted or renamed.' : error instanceof ApiError ? error.message : 'The recipe could not be loaded.' }),
      el('a', { class: 'button', href: '/recipes', text: 'Back to recipes' }))
  })
}
