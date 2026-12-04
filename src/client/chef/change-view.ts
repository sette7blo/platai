import { listRecipes, type RecipeSummary } from '../recipes/api.js'
import { el, icon } from '../shared/dom.js'
import { ICONS } from '../shared/icons.js'
import { changeRecipe } from './api.js'
import { errorMessage, errorText, working, type Chef } from './context.js'
import { recipeCard } from './recipe-card.js'

const CHANGES = [
  'Make it vegetarian', 'Make it vegan', 'Lighter', 'Dairy-free', 'Gluten-free', 'Kid-friendly',
  'Halve it', 'Double it', 'Instant Pot', 'Slow cooker'
]
const USE_PANTRY = 'Swap what I am missing for what I have'

// The changed recipe, saved as a new one: the original stays as it is.
function showChanged(chef: Chef, recipe: { slug: string, name: string }, change: string): void {
  const body = el('div', { class: 'chef-result' })
  chef.show({ title: 'Changed recipe', body })
  async function run(): Promise<void> {
    body.replaceChildren(working(`Changing ${recipe.name}...`))
    try {
      const result = await changeRecipe(recipe.slug, change, chef.useKitchen())
      body.replaceChildren(
        el('p', { class: 'chef-hint', text: `From your ${recipe.name}. Saving makes a new recipe; the original stays as it is.` }),
        recipeCard(chef, { recipe: result.recipe, changes: result.changes }))
    } catch (problem) {
      const retry = el('button', { type: 'button', class: 'button', text: 'Try again' })
      retry.addEventListener('click', () => void run())
      body.replaceChildren(errorMessage(errorText(problem, 'The recipe could not be changed.')), retry)
    }
  }
  void run()
}

function changeChoices(chef: Chef, recipe: { slug: string, name: string }): HTMLElement {
  const options = chef.useKitchen() ? [USE_PANTRY, ...CHANGES] : CHANGES
  const input = el('input', { class: 'input', id: 'chef-change', type: 'text', maxlength: 500, placeholder: 'Or describe it: no mushrooms, oven instead of grill', autocomplete: 'off' })
  const form = el('form', { class: 'chef-change-form' }, input, el('button', { type: 'submit', class: 'button button--accent', text: 'Change' }))
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    if (input.value.trim()) showChanged(chef, recipe, input.value.trim())
  })
  return el('div', { class: 'stack' },
    el('div', { class: 'chef-chips' }, ...options.map((text) => {
      const chip = el('button', { type: 'button', class: 'chip', text })
      chip.addEventListener('click', () => showChanged(chef, recipe, text))
      return chip
    })),
    el('label', { class: 'visually-hidden', for: 'chef-change', text: 'Describe a change' }),
    form)
}

// Pick one of the user's recipes by name.
function picker(onPick: (recipe: RecipeSummary) => void): HTMLElement {
  const search = el('input', { type: 'search', placeholder: 'Search your recipes', autocomplete: 'off', enterkeyhint: 'search' })
  const results = el('ul', { class: 'chef-picker' })
  let request = 0
  async function load(): Promise<void> {
    const id = ++request
    try {
      const { recipes } = await listRecipes(new URLSearchParams({ q: search.value.trim(), limit: '30' }))
      if (id !== request) return
      results.replaceChildren(...(recipes.length ? recipes.map((recipe) => {
        const button = el('button', { type: 'button', class: 'chef-picker-item', text: recipe.name })
        button.addEventListener('click', () => onPick(recipe))
        return el('li', {}, button)
      }) : [el('li', { class: 'muted', text: 'No recipe matches.' })]))
    } catch (problem) {
      if (id === request) results.replaceChildren(el('li', {}, errorMessage(errorText(problem, 'Recipes could not be loaded.'))))
    }
  }
  search.addEventListener('input', () => void load())
  void load()
  return el('div', { class: 'stack' }, el('label', { class: 'search-field', 'aria-label': 'Search your recipes' }, icon(ICONS.search, 18), search), results)
}

export function showChangeForm(chef: Chef): void {
  const body = el('div', { class: 'stack' })
  const choose = (recipe: { slug: string, name: string }, canSwitch: boolean): void => {
    const other = el('button', { type: 'button', class: 'button button--small button--quiet', text: 'Choose another recipe' })
    other.addEventListener('click', () => body.replaceChildren(picker((picked) => choose(picked, true))))
    body.replaceChildren(
      el('div', { class: 'chef-chosen' }, el('p', {}, 'Change ', el('strong', { text: recipe.name })), canSwitch || chef.recipePage ? other : ''),
      changeChoices(chef, recipe))
  }
  if (chef.recipePage) choose(chef.recipePage, false)
  else body.replaceChildren(picker((picked) => choose(picked, true)))
  chef.show({ title: 'Change a recipe', body })
}
