import type { RecipeSummary } from '../recipes/api.js'
import { addDays } from './week.js'

// Recipes to suggest on Today when nothing is planned: favourites first,
// then the ones cooked longest ago (never cooked counts as longest), leaving
// out anything cooked in the last week.
export function cookAgain(recipes: RecipeSummary[], today: string, count = 4): RecipeSummary[] {
  const recent = addDays(today, -7)
  const cooked = (recipe: RecipeSummary): string => recipe.lastCooked?.slice(0, 10) ?? ''
  return recipes
    .filter((recipe) => !recipe.archived && cooked(recipe) <= recent)
    .sort((a, b) => Number(b.favourite) - Number(a.favourite) || cooked(a).localeCompare(cooked(b)) || a.name.localeCompare(b.name))
    .slice(0, count)
}
