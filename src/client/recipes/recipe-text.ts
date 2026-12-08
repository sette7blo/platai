// A recipe as plain text for sharing: what someone needs to cook it, at the
// servings shown on the page. Personal notes stay private.
import type { IngredientLine, Recipe } from './api.js'
import { groupItems } from './groups.js'
import { formatMinutes } from './library-filters.js'
import { formatAmount } from './quantity-format.js'
import { scaleFactor, scaleLine } from './scaling.js'
import type { UnitSystem } from './units-table.js'

// "2 cups flour, sifted (optional)"; "salt, to taste"; a line without a food
// is a free note. The card leaves notes out to keep lines short.
export function ingredientText(line: IngredientLine, system: UnitSystem, options: { notes?: boolean } = {}): string {
  const counted = !line.unit && (line.quantityMax ?? line.quantity ?? 0) > 1
  const food = counted ? line.foodPlural ?? line.food : line.food
  if (!food) return line.note ?? line.original ?? ''
  const amount = formatAmount(line.quantity, line.quantityMax, line.unit, system)
  const note = options.notes !== false && line.note ? `, ${line.note}` : ''
  const text = line.quantity === null
    ? `${food}${amount ? `, ${amount}` : ''}${note}`
    : `${[amount, food].filter(Boolean).join(' ')}${note}`
  return line.optional ? `${text} (optional)` : text
}

export function servingsText(servings: number): string {
  return `${Number(servings.toFixed(2))} serving${servings === 1 ? '' : 's'}`
}

// One time for the whole recipe: the total, else prep and cook added up.
export function recipeTime(recipe: Pick<Recipe, 'prepMinutes' | 'cookMinutes' | 'totalMinutes'>): string {
  const minutes = recipe.totalMinutes
    ?? (recipe.prepMinutes !== null || recipe.cookMinutes !== null ? (recipe.prepMinutes ?? 0) + (recipe.cookMinutes ?? 0) : null)
  return minutes ? formatMinutes(minutes) : ''
}

export function scaledIngredients(recipe: Recipe, servings: number): IngredientLine[] {
  const factor = scaleFactor(recipe.servings, servings)
  return recipe.ingredients.map((line) => scaleLine(line, factor))
}

function sourceUrl(recipe: Recipe): string | null {
  if (!recipe.sourceUrl) return null
  try {
    const url = new URL(recipe.sourceUrl)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null
  } catch {
    return null
  }
}

export function recipeShareText(recipe: Recipe, servings: number, system: UnitSystem): string {
  const blocks: string[] = [recipe.name]
  blocks.push([servingsText(servings), recipeTime(recipe)].filter(Boolean).join(' · '))
  const ingredients = scaledIngredients(recipe, servings)
  if (ingredients.length) {
    blocks.push(['Ingredients', ...groupItems(ingredients).flatMap(({ group, items }) =>
      [group ? `${group}:` : null, ...items.map((line) => `- ${ingredientText(line, system)}`)].filter((line): line is string => line !== null))].join('\n'))
  }
  if (recipe.steps.length) {
    let number = 0
    blocks.push(['Steps', ...groupItems(recipe.steps).flatMap(({ group, items }) =>
      [group ? `${group}:` : null, ...items.map((step) => `${++number}. ${step.text}`)].filter((line): line is string => line !== null))].join('\n'))
  }
  const source = sourceUrl(recipe)
  if (source) blocks.push(`Source: ${source}`)
  return blocks.join('\n\n')
}
