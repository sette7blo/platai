// What Chef is told about the kitchen (ADR 007): plain text for the AI, and
// a library recipe as schema.org for a change or a picture.

const MAX_RECIPES = 200

function amount(item) {
  if (item.quantity === null) return item.staple ? 'staple' : 'some'
  return `${item.quantity}${item.unit ? ` ${item.unit}` : ''}`
}

function ingredientText(line) {
  if (line.original) return line.original
  return [line.quantity, line.unit, line.food, line.note].filter((part) => part !== null && part !== '').join(' ')
}

function stepText(step) {
  return typeof step === 'string' ? step : step?.text ?? ''
}

export function kitchenSummary({ recipeService, pantryService, mealPlanService }) {
  const pantry = pantryService.listItems()
  const { recipes, total } = recipeService.listRecipes({ limit: MAX_RECIPES })
  const { from, to, entries } = mealPlanService.listEntries()
  const lines = [
    `Pantry (${pantry.length} items): ${pantry.length ? pantry.map((item) => `${item.food} (${amount(item)})`).join(', ') : 'empty'}.`,
    `Recipe library (${total} recipes${total > recipes.length ? `, first ${recipes.length}` : ''}):`
  ]
  for (const recipe of recipes) {
    const details = [recipe.category, recipe.totalMinutes ? `${recipe.totalMinutes} min` : null, recipe.favourite ? 'favourite' : null].filter(Boolean)
    lines.push(`- ${recipe.name}${details.length ? ` (${details.join(', ')})` : ''}`)
  }
  const planned = entries.map((entry) => `${entry.date} ${entry.slot}: ${entry.recipe?.name ?? entry.note ?? ''}${entry.cooked ? ' (cooked)' : ''}`)
  lines.push(`Meal plan ${from} to ${to}: ${planned.length ? planned.join('; ') : 'nothing planned'}.`)
  return lines.join('\n')
}

// The recipe the user has open, for the chat.
export function recipeDetails(recipe) {
  return [
    `The user is looking at their recipe "${recipe.name}" (serves ${recipe.servings}${recipe.totalMinutes ? `, ${recipe.totalMinutes} min` : ''}).`,
    'Ingredients:',
    ...recipe.ingredients.map((line) => `- ${ingredientText(line)}${line.optional ? ' (optional)' : ''}`),
    'Steps:',
    ...recipe.steps.map((step, index) => `${index + 1}. ${stepText(step)}`)
  ].join('\n')
}

// A library recipe in the shape Chef answers with.
export function recipeAsSchema(recipe) {
  return {
    '@type': 'Recipe',
    name: recipe.name,
    ...(recipe.description ? { description: recipe.description } : {}),
    recipeYield: `${recipe.servings} servings`,
    ...(recipe.totalMinutes ? { totalTime: `PT${recipe.totalMinutes}M` } : {}),
    ...(recipe.category ? { recipeCategory: recipe.category } : {}),
    ...(recipe.cuisine ? { recipeCuisine: recipe.cuisine } : {}),
    recipeIngredient: recipe.ingredients.map((line) => `${ingredientText(line)}${line.optional ? ' (optional)' : ''}`),
    recipeInstructions: recipe.steps.map(stepText).filter(Boolean)
  }
}
