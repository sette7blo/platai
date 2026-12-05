import { el, icon } from '../shared/dom.js'
import { ApiError } from '../shared/http.js'
import { ICONS } from '../shared/icons.js'
import { estimateCalories, type ChefRecipe } from '../chef/api.js'
import type { Draft } from './editor-model.js'

// Calories per serving in the recipe form (ADR 008). Typing a number makes
// it the user's own; Estimate asks Chef from the recipe as it stands and
// marks the number as an estimate. `describe` is null without AI.
export function caloriesField(draft: Draft, errorSlot: HTMLElement, describe: (() => ChefRecipe | null) | null): HTMLElement {
  const input = el('input', { class: 'input', type: 'text', id: 'recipe-calories', inputmode: 'numeric', maxlength: 5, placeholder: 'kcal', value: draft.calories })
  const hint = el('span', { class: 'field-hint' })
  const showHint = (text?: string): void => {
    hint.textContent = text ?? (draft.caloriesEstimated ? 'Estimated by Chef. Typing a number replaces the estimate.' : 'Per serving. Not changed by scaling.')
  }
  input.addEventListener('input', () => {
    draft.calories = input.value
    draft.caloriesEstimated = false
    showHint()
  })

  let estimate: HTMLButtonElement | null = null
  if (describe) {
    const button = el('button', { type: 'button', class: 'button button--small' }, icon(ICONS.flame, 16), 'Estimate')
    button.addEventListener('click', async () => {
      const recipe = describe()
      if (!recipe) {
        showHint('Add a name and ingredients first.')
        return
      }
      button.disabled = true
      showHint('Chef is adding up the ingredients...')
      try {
        const calories = await estimateCalories(recipe)
        input.value = String(calories)
        draft.calories = input.value
        draft.caloriesEstimated = true
        showHint()
      } catch (problem) {
        showHint(problem instanceof ApiError ? problem.message : 'The calories could not be estimated.')
      } finally {
        button.disabled = false
      }
    })
    estimate = button
  }
  showHint()
  return el('div', { class: 'field' },
    el('label', { class: 'field-label', for: 'recipe-calories', text: 'Calories per serving' }),
    el('div', { class: 'calories-row' }, input, estimate),
    hint,
    errorSlot)
}
