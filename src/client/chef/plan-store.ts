import type { MealSlot } from '../plan/api.js'
import type { PlannedMeal, PlanRequest } from './api.js'

const STORE = 'platai-chef-plan'

// A meal in a plan Chef made, as kept in the browser: whether it is on the
// plan already.
export interface StoredMeal extends PlannedMeal {
  added?: boolean
}

// The plan Chef made, kept for the tab so it survives leaving Chef.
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
