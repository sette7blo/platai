import { el, icon } from '../shared/dom.js'
import { ICONS } from '../shared/icons.js'
import { ApiError } from '../shared/http.js'
import { updateRecipe, type RecipeSummary } from './api.js'
import { formatCalories } from './calories.js'
import { categoryLabel } from './categories.js'
import { formatMinutes } from './library-filters.js'

export function recipeImage(image: string | null, className: string, label = ''): HTMLElement {
  if (image) return el('img', { class: className, src: image, alt: '', loading: 'lazy', decoding: 'async' })
  return el('div', { class: `${className} recipe-image-empty`, 'aria-hidden': 'true' }, icon(ICONS.plate, 34), label ? el('span', { text: label }) : null)
}

export function recipeCard(recipe: RecipeSummary): HTMLElement {
  const favourite = el('button', {
    type: 'button',
    class: 'recipe-card-favourite',
    'aria-pressed': String(recipe.favourite),
    'aria-label': `Favourite ${recipe.name}`
  }, icon(ICONS.star, 18))
  favourite.addEventListener('click', async () => {
    const next = !(favourite.getAttribute('aria-pressed') === 'true')
    favourite.setAttribute('aria-pressed', String(next))
    try {
      await updateRecipe(recipe.slug, { favourite: next })
    } catch (error) {
      favourite.setAttribute('aria-pressed', String(!next))
      window.alert(error instanceof ApiError ? error.message : 'The favourite could not be saved.')
    }
  })
  // The category is left out on phones, where the card is narrow.
  const meta = [
    el('span', { class: 'recipe-card-category', text: categoryLabel(recipe.category) }),
    recipe.totalMinutes !== null ? el('span', { text: formatMinutes(recipe.totalMinutes) }) : null,
    recipe.calories ? el('span', { text: formatCalories(recipe.calories, recipe.caloriesEstimated, true) }) : null
  ].filter((part) => part !== null)
  return el('li', { class: 'recipe-card' },
    el('a', { class: 'recipe-card-link', href: `/recipes/${recipe.slug}` },
      el('div', { class: 'recipe-card-frame' }, recipeImage(recipe.image, 'recipe-card-image')),
      el('div', { class: 'recipe-card-body' },
        el('h2', { class: 'recipe-card-name', text: recipe.name }),
        el('p', { class: 'recipe-card-meta' }, ...meta))),
    favourite)
}
