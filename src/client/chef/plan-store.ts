import type { MealSlot } from '../plan/api.js'
import type { PlannedMeal, PlanRequest } from './api.js'

const STORE = 'platai-chef-plan'

// A meal in a plan Chef made, as kept in the browser: whether it is on the
// plan already, and the inbox item a new dish was saved as.
export interface StoredMeal extends PlannedMeal {
  added?: boolean
  inboxId?: number
}

// The plan Chef made, kept for the tab so it survives leaving Chef, such as
// to approve a new dish in the inbox.
export interface StoredPlan {
  request: PlanRequest
  slots: MealSlot[]
  weekStart: 'monday' | 'sunday'
  meals: StoredMeal[]
  note: string
  servings: number
  skipped: number
}

export function loadPlan(): StoredPlan | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(STORE) ?? 'null') as StoredPlan | null
    return value && Array.isArray(value.meals) && value.request ? value : null
  } catch {
    return null
  }
}

export function savePlan(plan: StoredPlan): void {
  try {
    sessionStorage.setItem(STORE, JSON.stringify(plan))
  } catch {
    // Storage full or blocked: the plan still works while Chef is open.
  }
}

export function clearPlan(): void {
  sessionStorage.removeItem(STORE)
}

// An inbox item was approved: a new dish saved from the plan becomes that
// recipe, ready to add. True when the item belonged to the plan.
export function planApproved(inboxId: number, recipe: { slug: string, name: string, totalMinutes: number | null }): boolean {
  const plan = loadPlan()
  const meal = plan?.meals.find((item) => item.inboxId === inboxId)
  if (!plan || !meal) return false
  Object.assign(meal, { kind: 'recipe', slug: recipe.slug, name: recipe.name, totalMinutes: recipe.totalMinutes, inboxId: undefined, why: meal.why })
  savePlan(plan)
  return true
}
