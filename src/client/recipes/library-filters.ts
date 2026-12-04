// The library's filters live in the URL so a filtered view can be shared,
// bookmarked and restored with Back. Pure: no DOM.

export interface LibraryFilters {
  q: string
  category: string
  tag: string
  favourite: boolean
  canMake: boolean
  maxMinutes: string
  sort: LibrarySort
  archived: boolean
}

export type LibrarySort = 'name' | 'newest' | 'recent' | 'most'

export const TIME_LIMITS = ['20', '40', '60']
const SORT_KEYS: LibrarySort[] = ['name', 'newest', 'recent', 'most']

export function readSort(value: string | null): LibrarySort {
  return SORT_KEYS.find((key) => key === value) ?? 'name'
}

export function readFilters(query: URLSearchParams): LibraryFilters {
  const maxMinutes = query.get('maxMinutes') ?? ''
  return {
    q: query.get('q') ?? '',
    category: query.get('category') ?? '',
    tag: query.get('tag') ?? '',
    favourite: query.get('favourite') === '1',
    canMake: query.get('canMake') === '1',
    maxMinutes: TIME_LIMITS.includes(maxMinutes) ? maxMinutes : '',
    sort: readSort(query.get('sort')),
    archived: query.get('archived') === '1'
  }
}

// Only non-default values are written, so the plain library is just /recipes.
export function filtersToQuery(filters: LibraryFilters): URLSearchParams {
  const query = new URLSearchParams()
  if (filters.q.trim()) query.set('q', filters.q.trim())
  if (filters.category) query.set('category', filters.category)
  if (filters.tag) query.set('tag', filters.tag)
  if (filters.favourite) query.set('favourite', '1')
  if (filters.canMake) query.set('canMake', '1')
  if (filters.maxMinutes) query.set('maxMinutes', filters.maxMinutes)
  if (filters.sort !== 'name') query.set('sort', filters.sort)
  if (filters.archived) query.set('archived', '1')
  return query
}

export function hasFilters(filters: LibraryFilters): boolean {
  return filtersToQuery({ ...filters, sort: 'name' }).toString() !== ''
}

export function formatMinutes(minutes: number | null): string {
  if (minutes === null) return ''
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest ? `${hours} h ${rest} min` : `${hours} h`
}
