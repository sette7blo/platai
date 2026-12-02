import categories from '../../shared/recipe-categories.json' with { type: 'json' }

import type { PageContext } from '../app/pages.js'
import { el, icon } from '../shared/dom.js'
import { ApiError } from '../shared/http.js'
import { listRecipes, type RecipeSummary } from './api.js'
import { filtersToQuery, formatMinutes, hasFilters, readFilters, TIME_LIMITS, type LibraryFilters } from './library-filters.js'

const PAGE_SIZE = 48
const STAR = ['M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z']
const CLOCK = ['M12 7v5l3 2', 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z']

export function categoryLabel(key: string): string {
  return categories.find((category) => category.key === key)?.label ?? key
}

function card(recipe: RecipeSummary): HTMLElement {
  const picture = recipe.image
    ? el('img', { class: 'recipe-card-image', src: recipe.image, alt: '', loading: 'lazy' })
    : el('div', { class: 'recipe-card-image recipe-card-image--empty', 'aria-hidden': 'true' })
  return el('li', {},
    el('a', { class: 'recipe-card', href: `/recipes/${recipe.slug}` },
      picture,
      el('div', { class: 'recipe-card-body' },
        el('span', { class: 'recipe-card-name', text: recipe.name }),
        el('span', { class: 'recipe-card-meta' },
          recipe.totalMinutes !== null ? el('span', { class: 'recipe-card-time' }, icon(CLOCK, 16), formatMinutes(recipe.totalMinutes)) : null,
          recipe.favourite ? el('span', { class: 'recipe-card-favourite', 'aria-label': 'Favourite' }, icon(STAR, 16)) : null))))
}

export function renderLibrary(main: HTMLElement, context: PageContext): () => void {
  context.setTitle('Recipes')
  let filters = readFilters(context.query)
  let offset = 0
  let requestId = 0
  let searchTimer = 0

  const search = el('input', { class: 'input', type: 'search', placeholder: 'Search recipes, tags, ingredients', value: filters.q, 'aria-label': 'Search recipes', enterkeyhint: 'search' })
  const category = el('select', { class: 'select', 'aria-label': 'Category' },
    el('option', { value: '', text: 'All categories' }),
    ...categories.map((item) => el('option', { value: item.key, text: item.label, selected: item.key === filters.category })))
  const time = el('select', { class: 'select', 'aria-label': 'Total time' },
    el('option', { value: '', text: 'Any time' }),
    ...TIME_LIMITS.map((minutes) => el('option', { value: minutes, text: `Under ${minutes} min`, selected: minutes === filters.maxMinutes })))
  const sort = el('select', { class: 'select', 'aria-label': 'Sort' },
    el('option', { value: 'name', text: 'Name', selected: filters.sort === 'name' }),
    el('option', { value: 'newest', text: 'Recently added', selected: filters.sort === 'newest' }))
  const favourite = el('button', { type: 'button', class: 'chip', 'aria-pressed': String(filters.favourite) }, 'Favourites')
  const archived = el('button', { type: 'button', class: 'chip', 'aria-pressed': String(filters.archived) }, 'Archived')
  const tagChip = el('span')
  const summary = el('p', { class: 'muted library-summary', role: 'status' })
  const list = el('ul', { class: 'recipe-grid' })
  const more = el('button', { type: 'button', class: 'button', hidden: true, text: 'Show more' })

  function update(changes: Partial<LibraryFilters>): void {
    filters = { ...filters, ...changes }
    const query = filtersToQuery(filters).toString()
    history.replaceState(null, '', `/recipes${query ? `?${query}` : ''}`)
    renderTag()
    void load(true)
  }

  function renderTag(): void {
    if (!filters.tag) {
      tagChip.replaceChildren()
      return
    }
    const remove = el('button', { type: 'button', class: 'chip', 'aria-pressed': 'true', 'aria-label': `Remove tag filter ${filters.tag}` }, `#${filters.tag}  ×`)
    remove.addEventListener('click', () => update({ tag: '' }))
    tagChip.replaceChildren(remove)
  }

  async function load(reset: boolean): Promise<void> {
    const id = ++requestId
    if (reset) offset = 0
    const query = filtersToQuery(filters)
    query.set('limit', String(PAGE_SIZE))
    query.set('offset', String(offset))
    if (reset) summary.textContent = 'Loading...'
    try {
      const result = await listRecipes(query)
      if (id !== requestId) return
      const cards = result.recipes.map(card)
      if (reset) list.replaceChildren(...cards)
      else list.append(...cards)
      offset += result.recipes.length
      more.hidden = offset >= result.total
      summary.replaceChildren(summaryText(result.total))
    } catch (error) {
      if (id !== requestId) return
      summary.replaceChildren(el('span', { class: 'message message--error', text: error instanceof ApiError ? error.message : 'Recipes could not be loaded.' }))
    }
  }

  function summaryText(total: number): Node {
    if (total) return document.createTextNode(`${total} recipe${total === 1 ? '' : 's'}`)
    if (hasFilters(filters)) {
      const clear = el('button', { type: 'button', class: 'button button--small', text: 'Clear filters' })
      clear.addEventListener('click', () => {
        search.value = ''
        category.value = ''
        time.value = ''
        favourite.setAttribute('aria-pressed', 'false')
        archived.setAttribute('aria-pressed', 'false')
        update({ q: '', category: '', tag: '', favourite: false, maxMinutes: '', archived: false })
      })
      return el('span', { class: 'row' }, 'No recipes match these filters.', clear)
    }
    return el('span', { class: 'stack library-empty' },
      el('strong', { text: 'No recipes yet.' }),
      el('span', { text: 'Add one by hand or import it from a recipe website.' }),
      el('span', { class: 'row' },
        el('a', { class: 'button button--primary', href: '/recipes/new', text: 'New recipe' }),
        el('a', { class: 'button', href: '/recipes/inbox', text: 'Import' })))
  }

  search.addEventListener('input', () => {
    window.clearTimeout(searchTimer)
    searchTimer = window.setTimeout(() => update({ q: search.value }), 250)
  })
  category.addEventListener('change', () => update({ category: category.value }))
  time.addEventListener('change', () => update({ maxMinutes: time.value }))
  sort.addEventListener('change', () => update({ sort: sort.value === 'newest' ? 'newest' : 'name' }))
  favourite.addEventListener('click', () => {
    favourite.setAttribute('aria-pressed', String(!filters.favourite))
    update({ favourite: !filters.favourite })
  })
  archived.addEventListener('click', () => {
    archived.setAttribute('aria-pressed', String(!filters.archived))
    update({ archived: !filters.archived })
  })
  more.addEventListener('click', () => void load(false))

  main.append(
    el('div', { class: 'page-header' },
      el('h1', { text: 'Recipes' }),
      el('div', { class: 'row' },
        el('a', { class: 'button', href: '/recipes/inbox', text: 'Inbox' }),
        el('a', { class: 'button button--primary', href: '/recipes/new', text: 'New recipe' }))),
    el('div', { class: 'library-filters' },
      search,
      el('div', { class: 'library-selects' }, category, time, sort),
      el('div', { class: 'row' }, favourite, archived, tagChip)),
    summary,
    list,
    el('div', { class: 'library-more' }, more))

  renderTag()
  void load(true)
  return () => window.clearTimeout(searchTimer)
}
