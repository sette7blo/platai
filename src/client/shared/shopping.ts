import categories from '../../shared/shopping-categories.json' with { type: 'json' }

// Shopping categories in aisle order, shared with the server.
export const SHOPPING_CATEGORIES: Array<{ key: string, label: string }> = categories

export function shoppingLabel(key: string): string {
  return SHOPPING_CATEGORIES.find((category) => category.key === key)?.label ?? 'Other'
}

export interface CategoryGroup<T> {
  key: string
  label: string
  items: T[]
}

// Items under their shopping category, in aisle order; unknown categories
// last. Items keep their order within a category.
export function groupByCategory<T extends { category: string }>(items: T[]): Array<CategoryGroup<T>> {
  const order = SHOPPING_CATEGORIES.map((category) => category.key)
  const groups = new Map<string, T[]>()
  for (const item of items) {
    const key = order.includes(item.category) ? item.category : 'other'
    groups.set(key, [...(groups.get(key) ?? []), item])
  }
  const rank = (key: string): number => (order.indexOf(key) === -1 ? order.length : order.indexOf(key))
  return [...groups.entries()]
    .sort(([a], [b]) => rank(a) - rank(b))
    .map(([key, grouped]) => ({ key, label: shoppingLabel(key), items: grouped }))
}
