import categories from '../../shared/recipe-categories.json' with { type: 'json' }

export const CATEGORIES: Array<{ key: string, label: string }> = categories

export function categoryLabel(key: string): string {
  return CATEGORIES.find((category) => category.key === key)?.label ?? key
}
