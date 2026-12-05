// Recipe -> schema.org Recipe JSON, with Platai's own fields under `platai`
// so the file imports back without loss. instruction.md 13, ADR 002.
import { pluralFoodName } from '../ingredients/food-names.js'
import { formatFraction, getUnit, unitLabel } from '../ingredients/units.js'

export const EXPORT_VERSION = 1

export function isoDuration(minutes) {
  if (minutes === null || minutes === undefined) return undefined
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (!hours) return `PT${rest}M`
  return rest ? `PT${hours}H${rest}M` : `PT${hours}H`
}

function number(value, unitKey) {
  return getUnit(unitKey)?.system === 'metric' ? String(Number(value.toFixed(2))) : formatFraction(value)
}

// "1 1/2 cups flour, sifted (optional)", in the unit it was entered in.
export function ingredientText(line) {
  const parts = []
  if (line.quantity !== null) {
    const max = line.quantityMax !== null ? `-${number(line.quantityMax, line.unit)}` : ''
    parts.push(`${number(line.quantity, line.unit)}${max}`)
  }
  if (line.unit) parts.push(unitLabel(line.unit, line.quantityMax ?? line.quantity))
  if (line.food) {
    const counted = !line.unit && (line.quantityMax ?? line.quantity ?? 0) > 1
    parts.push(counted ? pluralFoodName(line.food) : line.food)
  }
  let text = parts.join(' ')
  if (line.unit === 'to-taste' && line.food) text = `${line.food} to taste`
  if (line.note) text = text ? `${text}, ${line.note}` : line.note
  if (line.optional) text = `${text} (optional)`
  return text || line.original || ''
}

function instructions(steps) {
  const result = []
  for (const step of steps) {
    const howTo = { '@type': 'HowToStep', text: step.text }
    if (!step.group) {
      result.push(howTo)
      continue
    }
    const last = result.at(-1)
    if (last?.['@type'] === 'HowToSection' && last.name === step.group) last.itemListElement.push(howTo)
    else result.push({ '@type': 'HowToSection', name: step.group, itemListElement: [howTo] })
  }
  return result
}

function absolute(pathname, baseUrl) {
  if (!pathname) return undefined
  return baseUrl ? new URL(pathname, baseUrl).href : pathname
}

// `recipe` is the shape getRecipe returns.
export function toSchemaOrg(recipe, { notes = false, baseUrl } = {}) {
  const json = {
    '@context': 'https://schema.org',
    '@type': 'Recipe',
    name: recipe.name,
    description: recipe.description ?? undefined,
    image: absolute(recipe.image, baseUrl),
    url: recipe.sourceUrl ?? undefined,
    recipeYield: recipe.yieldText ? [String(recipe.servings), recipe.yieldText] : String(recipe.servings),
    prepTime: isoDuration(recipe.prepMinutes),
    cookTime: isoDuration(recipe.cookMinutes),
    totalTime: isoDuration(recipe.totalMinutes),
    nutrition: recipe.calories ? { '@type': 'NutritionInformation', calories: `${recipe.calories} calories` } : undefined,
    recipeCategory: recipe.category,
    recipeCuisine: recipe.cuisine ?? undefined,
    keywords: recipe.tags.length ? recipe.tags.join(', ') : undefined,
    recipeIngredient: recipe.ingredients.map(ingredientText),
    recipeInstructions: instructions(recipe.steps),
    platai: {
      version: EXPORT_VERSION,
      slug: recipe.slug,
      servings: recipe.servings,
      yieldText: recipe.yieldText,
      prepMinutes: recipe.prepMinutes,
      cookMinutes: recipe.cookMinutes,
      totalMinutes: recipe.totalMinutes,
      calories: recipe.calories,
      caloriesEstimated: recipe.caloriesEstimated,
      category: recipe.category,
      tags: recipe.tags,
      rating: recipe.rating,
      favourite: recipe.favourite,
      sourceName: recipe.sourceName,
      ingredients: recipe.ingredients.map((line) => ({
        group: line.group,
        quantity: line.quantity,
        quantityMax: line.quantityMax,
        unit: line.unit,
        food: line.food,
        note: line.note,
        optional: line.optional,
        original: line.original
      })),
      steps: recipe.steps
    }
  }
  if (notes) json.platai.notes = recipe.notes
  return JSON.parse(JSON.stringify(json))
}
