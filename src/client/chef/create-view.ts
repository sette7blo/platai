import { el, icon } from '../shared/dom.js'
import { ICONS } from '../shared/icons.js'
import { createRecipe, type CreateRequest } from './api.js'
import { errorMessage, errorText, working, type Chef } from './context.js'
import { recipeCard } from './recipe-card.js'

const TIMES: Array<[string, number | undefined]> = [['15 min', 15], ['30 min', 30], ['45 min', 45], ['1 hour', 60], ['2 hours', 120], ['Any time', undefined]]
const METHODS: Array<[string, CreateRequest['method']]> = [['Any way', undefined], ['Slow cooker', 'slow-cooker'], ['Make ahead', 'make-ahead']]
const PANTRY: Array<[string, CreateRequest['pantry']]> = [['Only what I have', 'only'], ['Mostly what I have', 'mostly'], ['Anything', 'any']]

function choices<T>(name: string, options: Array<[string, T]>, initial: T, onPick: (value: T) => void): HTMLElement {
  let current = initial
  const row = el('div', { class: 'chef-chips', role: 'radiogroup', 'aria-label': name })
  const draw = (): void => {
    row.replaceChildren(...options.map(([label, value]) => {
      const chip = el('button', { type: 'button', class: 'chip', role: 'radio', 'aria-checked': String(value === current), text: label })
      chip.addEventListener('click', () => {
        current = value
        onPick(value)
        draw()
      })
      return chip
    }))
  }
  draw()
  return row
}

// Writes a recipe for `request` and shows it; "Try another" asks again for
// something different from what was shown.
export function showCreated(chef: Chef, request: CreateRequest, saved?: { onSaved: (inboxId: number) => void, text: string }): void {
  const body = el('div', { class: 'chef-result' })
  const shown: string[] = []
  chef.show({ title: 'Your recipe', body })

  async function write(): Promise<void> {
    body.replaceChildren(working('Chef is writing your recipe...'))
    try {
      const { recipe, note } = await createRecipe({ ...request, useKitchen: chef.useKitchen(), exclude: shown.slice(-5) })
      shown.push(recipe.name)
      body.replaceChildren(recipeCard(chef, { recipe, note, onAnother: () => void write(), onSaved: saved?.onSaved, savedText: saved?.text }))
    } catch (problem) {
      const retry = el('button', { type: 'button', class: 'button', text: 'Try again' })
      retry.addEventListener('click', () => void write())
      body.replaceChildren(errorMessage(errorText(problem, 'Chef could not write a recipe.')), retry)
    }
  }
  void write()
}

export function showCreateForm(chef: Chef, idea = ''): void {
  const request: CreateRequest = { idea, pantry: 'mostly', useKitchen: true }
  const ideaInput = el('input', { class: 'input', id: 'chef-idea', type: 'text', maxlength: 300, value: idea, placeholder: 'Something with cabbage, a Thai curry, a birthday cake', autocomplete: 'off', required: true })
  const servings = el('input', { class: 'input chef-servings', id: 'chef-servings', type: 'number', inputmode: 'numeric', min: 1, max: 50, placeholder: 'Household' })
  const avoid = el('input', { class: 'input', id: 'chef-avoid', type: 'text', maxlength: 300, placeholder: 'No dairy, vegetarian, no nuts', autocomplete: 'off' })
  const problem = el('div', { role: 'status' })
  const submit = el('button', { type: 'submit', class: 'button button--accent chef-submit' }, icon(ICONS.sparkle, 18), 'Create recipe')
  const pantryField = el('div', { class: 'field' },
    el('span', { class: 'field-label', text: 'Ingredients' }),
    choices('Ingredients', PANTRY, request.pantry, (value) => { request.pantry = value }))
  pantryField.hidden = !chef.useKitchen()

  const form = el('form', { class: 'stack chef-form-view' },
    el('div', { class: 'field' }, el('label', { class: 'field-label', for: 'chef-idea', text: 'What would you like?' }), ideaInput),
    el('div', { class: 'chef-form-row' },
      el('div', { class: 'field' }, el('label', { class: 'field-label', for: 'chef-servings', text: 'Servings' }), servings),
      el('div', { class: 'field' }, el('span', { class: 'field-label', text: 'Time' }),
        choices('Time', TIMES, request.maxMinutes, (value) => { request.maxMinutes = value }))),
    el('div', { class: 'field' }, el('span', { class: 'field-label', text: 'Cooking' }),
      choices('Cooking', METHODS, request.method, (value) => { request.method = value })),
    pantryField,
    el('div', { class: 'field' }, el('label', { class: 'field-label', for: 'chef-avoid', text: 'Avoid or diet' }), avoid),
    problem,
    submit)

  form.addEventListener('submit', (event) => {
    event.preventDefault()
    const text = ideaInput.value.trim()
    if (!text) {
      problem.replaceChildren(errorMessage('Say what you would like to cook.'))
      ideaInput.focus()
      return
    }
    const count = servings.value.trim() ? Number(servings.value) : undefined
    if (count !== undefined && !(Number.isInteger(count) && count >= 1 && count <= 50)) {
      problem.replaceChildren(errorMessage('Servings must be a whole number from 1 to 50.'))
      return
    }
    showCreated(chef, { ...request, idea: text, servings: count, avoid: avoid.value.trim() || undefined })
  })
  chef.show({ title: 'Create a recipe', body: form })
  if (!idea) ideaInput.focus()
}
