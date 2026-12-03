// Cook mode's position in a recipe. Pure: no DOM, so it can be tested.

export interface CookStep {
  number: number
  group: string | null
  text: string
}

export function cookSteps(steps: Array<{ group: string | null, text: string }>): CookStep[] {
  return steps.map((step, index) => ({ number: index + 1, group: step.group, text: step.text }))
}

// A 1-based step number from the URL, kept within the recipe.
export function readStep(value: string | null, total: number): number {
  const number = Number.parseInt(value ?? '', 10)
  if (!Number.isFinite(number) || total < 1) return 1
  return Math.min(total, Math.max(1, number))
}

// Servings from the URL; the recipe's own when missing or not a sensible number.
export function readServings(value: string | null, base: number): number {
  const number = Number(value)
  return value && Number.isFinite(number) && number > 0 && number <= 1000 ? number : base
}

// The cook mode address for a step, keeping other parameters.
export function stepQuery(query: URLSearchParams, step: number): string {
  const next = new URLSearchParams(query)
  if (step > 1) next.set('step', String(step))
  else next.delete('step')
  const text = next.toString()
  return text ? `?${text}` : ''
}

// A horizontal swipe long enough and clearly sideways changes step:
// right to left goes forward.
export function swipeDirection(dx: number, dy: number): -1 | 0 | 1 {
  if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return 0
  return dx < 0 ? 1 : -1
}
