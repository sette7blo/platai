// Chef: a conversation about cooking with the AI (instruction.md 14.1). It
// reads the kitchen to give the AI context and writes nothing: a recipe it
// proposes is saved by the user through the JSON import, into the inbox.
import { httpError } from '../shared/http.js'

const MAX_MESSAGES = 40
const MAX_MESSAGE = 4000
const MAX_TOTAL = 24000
const MAX_RECIPES = 200

function readMessages(value) {
  if (!Array.isArray(value) || !value.length || value.length > MAX_MESSAGES) {
    throw httpError(`messages must be a list of 1 to ${MAX_MESSAGES} messages`, 400)
  }
  const messages = value.map((message) => {
    if (!message || typeof message !== 'object' || !['user', 'assistant'].includes(message.role) || typeof message.content !== 'string') {
      throw httpError('Each message needs a role (user or assistant) and content', 400)
    }
    const content = message.content.trim()
    if (!content) throw httpError('A message cannot be empty', 400)
    if (content.length > MAX_MESSAGE) throw httpError(`A message can be at most ${MAX_MESSAGE} characters`, 400)
    return { role: message.role, content }
  })
  if (messages.at(-1).role !== 'user') throw httpError('The last message must be from the user', 400)
  // The oldest turns go first when the conversation grows too long.
  let total = messages.reduce((sum, message) => sum + message.content.length, 0)
  while (total > MAX_TOTAL && messages.length > 1) total -= messages.shift().content.length
  if (messages[0].role !== 'user') messages.shift()
  return messages
}

function amount(item) {
  if (item.quantity === null) return item.staple ? 'staple' : 'some'
  return `${item.quantity}${item.unit ? ` ${item.unit}` : ''}`
}

function ingredientText(line) {
  if (line.original) return line.original
  return [line.quantity, line.unit, line.food, line.note].filter((part) => part !== null && part !== '').join(' ')
}

export function createChefService({ aiService, recipeService, pantryService, mealPlanService }) {
  function kitchenSummary() {
    const pantry = pantryService.listItems()
    const { recipes, total } = recipeService.listRecipes({ limit: MAX_RECIPES })
    const { from, to, entries } = mealPlanService.listEntries()
    const lines = []
    lines.push(`Pantry (${pantry.length} items): ${pantry.length ? pantry.map((item) => `${item.food} (${amount(item)})`).join(', ') : 'empty'}.`)
    lines.push(`Recipe library (${total} recipes${total > recipes.length ? `, first ${recipes.length}` : ''}):`)
    for (const recipe of recipes) {
      const details = [recipe.category, recipe.totalMinutes ? `${recipe.totalMinutes} min` : null, recipe.favourite ? 'favourite' : null].filter(Boolean)
      lines.push(`- ${recipe.name}${details.length ? ` (${details.join(', ')})` : ''}`)
    }
    const planned = entries.map((entry) => `${entry.date} ${entry.slot}: ${entry.recipe?.name ?? entry.note ?? ''}${entry.cooked ? ' (cooked)' : ''}`)
    lines.push(`Meal plan ${from} to ${to}: ${planned.length ? planned.join('; ') : 'nothing planned'}.`)
    return lines.join('\n')
  }

  function recipeDetails(slug) {
    const recipe = recipeService.getRecipe(slug)
    return [
      `The user is looking at their recipe "${recipe.name}" (serves ${recipe.servings}${recipe.totalMinutes ? `, ${recipe.totalMinutes} min` : ''}).`,
      'Ingredients:',
      ...recipe.ingredients.map((line) => `- ${ingredientText(line)}${line.optional ? ' (optional)' : ''}`),
      'Steps:',
      ...recipe.steps.map((step, index) => `${index + 1}. ${typeof step === 'string' ? step : step.text ?? ''}`)
    ].join('\n')
  }

  async function ask(body) {
    if (!aiService?.textReady) throw httpError('AI is not set up: set AI_ENABLED, AI_BASE_URL and AI_TEXT_MODEL', 503)
    if (!body || typeof body !== 'object') throw httpError('Body must be an object', 400)
    const messages = readMessages(body.messages)
    const useKitchen = body.useKitchen ?? true
    if (typeof useKitchen !== 'boolean') throw httpError('useKitchen must be true or false', 400)
    if (body.recipe !== undefined && body.recipe !== null && typeof body.recipe !== 'string') throw httpError('recipe must be a recipe slug', 400)
    // The open recipe is shared with the rest of the kitchen, under the same switch.
    const parts = []
    if (useKitchen && body.recipe) parts.push(recipeDetails(body.recipe))
    if (useKitchen) parts.push(kitchenSummary())
    return aiService.askChef({ kitchen: parts.length ? parts.join('\n\n') : null, messages })
  }

  return { ask, kitchenSummary }
}
