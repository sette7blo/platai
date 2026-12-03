// Cook mode and servings carried in a recipe page address, so Today can open
// a recipe ready to cook. Pure: no DOM, so it can be tested.

// Servings from the URL; the recipe's own when missing or not a sensible number.
export function readServings(value: string | null, base: number): number {
  const number = Number(value)
  return value && Number.isFinite(number) && number > 0 && number <= 1000 ? number : base
}

export function cookHref(slug: string, servings?: number | null): string {
  const query = new URLSearchParams({ cook: '1' })
  if (servings) query.set('servings', String(Number(servings.toFixed(2))))
  return `/recipes/${encodeURIComponent(slug)}?${query.toString()}`
}
