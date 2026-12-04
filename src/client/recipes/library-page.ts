import type { PageContext } from '../app/pages.js'
import { el, icon } from '../shared/dom.js'
import { ApiError } from '../shared/http.js'
import { ICONS } from '../shared/icons.js'
import { iconButton } from '../shared/page-chrome.js'
import { loadingRegion, pageEmpty, pageError, skeleton } from '../shared/page-states.js'
import { choiceGroup, openSheet } from '../shared/sheet.js'
import { listRecipes } from './api.js'
import { CATEGORIES, categoryLabel } from './categories.js'
import { filtersToQuery, hasFilters, readFilters, readSort, TIME_LIMITS, type LibraryFilters } from './library-filters.js'
import { recipeCard } from './recipe-card.js'
import { recipesHeading } from './section-heading.js'

const PAGE_SIZE = 48
const SORTS: Array<[LibraryFilters['sort'], string]> = [['name', 'Name'], ['newest', 'Recently added'], ['recent', 'Recently cooked'], ['most', 'Most cooked']]

// Filters in the sheet (the search field and the favourites star sit in the toolbar).
function sheetFilterCount(filters: LibraryFilters): number {
  return [filters.category, filters.maxMinutes, filters.canMake, filters.tag, filters.archived, filters.sort !== 'name'].filter(Boolean).length
}

function gridSkeleton(): HTMLElement {
  return loadingRegion('Loading recipes', 'recipe-grid', ...Array.from({ length: 8 }, () =>
    el('div', { class: 'recipe-card recipe-card--skeleton' }, skeleton({ aspect: '4 / 3', radius: 'sm' }), skeleton({ height: 14, width: '70%', radius: 'pill' }), skeleton({ height: 10, width: '45%', radius: 'pill' }))))
}

export function renderLibrary(main: HTMLElement, context: PageContext): () => void {
  let filters = readFilters(context.query)
  let offset = 0
  let requestId = 0
  let searchTimer = 0

  const search = el('input', { type: 'search', placeholder: 'Search recipes', value: filters.q, 'aria-label': 'Search recipes', enterkeyhint: 'search' })
  const favourites = iconButton('star', 'Favourites only', { pressed: filters.favourite })
  const filterButton = iconButton('filter', 'Filters')
  const create = iconButton('plus', 'New recipe', { href: '/recipes/new', primary: true })
  const active = el('div', { class: 'active-filters' })
  const count = el('p', { class: 'result-count', role: 'status' })
  const results = el('div')
  const more = el('button', { type: 'button', class: 'button', hidden: true, text: 'Show more' })
  const heading = recipesHeading(context, 'library')

  function update(changes: Partial<LibraryFilters>): void {
    filters = { ...filters, ...changes }
    const query = filtersToQuery(filters).toString()
    history.replaceState(null, '', `/recipes${query ? `?${query}` : ''}`)
    renderControls()
    void load(true)
  }

  function renderControls(): void {
    favourites.setAttribute('aria-pressed', String(filters.favourite))
    const n = sheetFilterCount(filters)
    if (n) filterButton.dataset.count = String(n)
    else delete filterButton.dataset.count
    const chips: Array<[string, Partial<LibraryFilters>]> = []
    if (filters.category) chips.push([categoryLabel(filters.category), { category: '' }])
    if (filters.maxMinutes) chips.push([`Under ${filters.maxMinutes} min`, { maxMinutes: '' }])
    if (filters.canMake) chips.push(['Can make now', { canMake: false }])
    if (filters.tag) chips.push([`#${filters.tag}`, { tag: '' }])
    if (filters.archived) chips.push(['Archived', { archived: false }])
    active.replaceChildren(...chips.map(([label, change]) => {
      const chip = el('button', { type: 'button', class: 'chip', 'aria-label': `Remove filter ${label}` }, label, icon(ICONS.close, 14))
      chip.addEventListener('click', () => update(change))
      return chip
    }))
  }

  async function load(reset: boolean): Promise<void> {
    const id = ++requestId
    if (reset) {
      offset = 0
      results.replaceChildren(gridSkeleton())
      count.textContent = ''
    }
    const query = filtersToQuery(filters)
    query.set('limit', String(PAGE_SIZE))
    query.set('offset', String(offset))
    try {
      const result = await listRecipes(query)
      if (id !== requestId) return
      offset += result.recipes.length
      more.hidden = offset >= result.total
      count.textContent = result.total ? `${result.total} recipe${result.total === 1 ? '' : 's'}` : ''
      if (!result.total) {
        results.replaceChildren(emptyState())
        return
      }
      const cards = result.recipes.map(recipeCard)
      const grid = reset ? el('ul', { class: 'recipe-grid' }) : results.querySelector('.recipe-grid') ?? el('ul', { class: 'recipe-grid' })
      grid.append(...cards)
      if (reset) results.replaceChildren(grid)
    } catch (error) {
      if (id !== requestId) return
      results.replaceChildren(pageError(error instanceof ApiError ? error.message : 'Recipes could not be loaded.', () => void load(true)))
    }
  }

  function emptyState(): HTMLElement {
    if (hasFilters(filters)) {
      return pageEmpty({
        compact: true,
        title: 'No recipes match these filters.',
        action: { label: 'Clear filters', primary: false, onClick: clearAll }
      })
    }
    return pageEmpty({
      eyebrow: 'Your library',
      title: 'No recipes yet',
      description: 'Write one down, or bring one in from a recipe website through the inbox.',
      action: { label: 'New recipe', href: '/recipes/new' },
      secondary: { label: 'Import from a website', href: '/recipes/inbox' }
    })
  }

  function clearAll(): void {
    search.value = ''
    update({ q: '', category: '', tag: '', favourite: false, canMake: false, maxMinutes: '', archived: false })
  }

  function openFilters(): void {
    let draft = { ...filters }
    const content = el('div', {},
      choiceGroup('Category', [['', 'Any'], ...CATEGORIES.map((item): [string, string] => [item.key, item.label])], draft.category, (value) => { draft.category = value }),
      choiceGroup('Total time', [['', 'Any'], ...TIME_LIMITS.map((minutes): [string, string] => [minutes, `Under ${minutes} min`])], draft.maxMinutes, (value) => { draft.maxMinutes = value }),
      choiceGroup('Ingredients', [['', 'Any'], ['1', 'Can make now']], draft.canMake ? '1' : '', (value) => { draft.canMake = value === '1' }),
      choiceGroup('Sort by', SORTS, draft.sort, (value) => { draft.sort = readSort(value) }),
      choiceGroup('Show', [['', 'In use'], ['1', 'Archived']], draft.archived ? '1' : '', (value) => { draft.archived = value === '1' }))
    const reset = el('button', { type: 'button', class: 'button', text: 'Reset' })
    const apply = el('button', { type: 'button', class: 'button button--primary', text: 'Show recipes' })
    const sheet = openSheet({ title: 'Filters', content, footer: [reset, apply] })
    reset.addEventListener('click', () => {
      draft = { ...draft, category: '', maxMinutes: '', sort: 'name', archived: false, tag: '' }
      update(draft)
      sheet.close()
    })
    apply.addEventListener('click', () => {
      update(draft)
      sheet.close()
    })
  }

  search.addEventListener('input', () => {
    window.clearTimeout(searchTimer)
    searchTimer = window.setTimeout(() => update({ q: search.value }), 250)
  })
  favourites.addEventListener('click', () => update({ favourite: !filters.favourite }))
  filterButton.addEventListener('click', openFilters)
  more.addEventListener('click', () => void load(false))

  main.append(
    heading.element,
    el('div', { class: 'library-controls' },
      el('div', { class: 'toolbar' },
        el('label', { class: 'search-field' }, icon(ICONS.search, 18), search),
        el('div', { class: 'toolbar-actions' }, favourites, filterButton, create)),
      active,
      count),
    results,
    el('div', { class: 'library-more' }, more))

  renderControls()
  void load(true)
  return () => {
    window.clearTimeout(searchTimer)
    heading.dispose()
  }
}
