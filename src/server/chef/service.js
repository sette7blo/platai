// Chef: cooking help from the AI (instruction.md 14.1). It reads the kitchen
// to give the AI context (ADR 007) and writes nothing itself: a recipe is added
// to the library only when the user saves it, and a picture is stored only to be
// shown, then saved with a recipe or set by the user.
import { httpError } from '../shared/http.js'
import { kitchenSummary, recipeAsSchema, recipeDetails } from './kitchen.js'
import { readPantryAnswer, readPhoto } from './pantry-photo.js'
import { fittingRecipes, planCells, planContext, planWindow, readPlanAnswer, readPlanRequest } from './plan.js'
import {
  PANTRY_RULES, readBody, readFlag, readMessages, readRecipe, readText, readWholeNumber
} from './validation.js'

// A way of cooking that a time limit cannot say: hands-off for hours, or
// cooked ahead and served later.
const METHODS = {
  'slow-cooker': 'slow cooker: about 15 minutes of hands-on work, then hours in the slow cooker',
  'make-ahead': 'make ahead: cooked in advance and kept in the fridge, quick to serve or reheat'
}

const PANTRY_TEXT = {
  only: 'only what is in the pantry',
  mostly: 'mostly what is in the pantry',
  any: 'any ingredients; ignore the pantry'
}

export function createChefService({ aiService, recipeService, pantryService, mealPlanService, importService, profileService = null, defaultServings = () => 2 }) {
  const kitchen = () => kitchenSummary({ recipeService, pantryService, mealPlanService })

  function requireText() {
    if (!aiService?.textReady) throw httpError('AI is not set up: set AI_ENABLED, AI_BASE_URL and AI_TEXT_MODEL', 503)
  }

  // A recipe from the request: a library recipe by slug, or Chef's own.
  function resolveRecipe(value) {
    const read = readRecipe(value)
    if (read.slug) {
      const recipe = recipeService.getRecipe(read.slug)
      return { schema: recipeAsSchema(recipe), library: recipe }
    }
    return { schema: read.object, library: null }
  }

  async function ask(input) {
    requireText()
    const body = readBody(input)
    const messages = readMessages(body.messages)
    const useKitchen = readFlag(body.useKitchen, 'useKitchen', true)
    if (body.recipe !== undefined && body.recipe !== null && typeof body.recipe !== 'string') throw httpError('recipe must be a recipe slug', 400)
    // The open recipe is shared with the rest of the kitchen, under the same switch.
    const parts = []
    if (useKitchen && body.recipe) parts.push(recipeDetails(recipeService.getRecipe(body.recipe)))
    if (useKitchen) parts.push(kitchen())
    return aiService.askChef({ kitchen: parts.length ? parts.join('\n\n') : null, messages })
  }

  async function create(input) {
    requireText()
    const body = readBody(input)
    const idea = readText(body.idea, 'idea', 300, { required: true })
    const servings = readWholeNumber(body.servings, 'servings', 1, 50) ?? defaultServings()
    const maxMinutes = readWholeNumber(body.maxMinutes, 'maxMinutes', 5, 1440)
    const avoid = readText(body.avoid, 'avoid', 300)
    if (body.method !== undefined && body.method !== null && !Object.hasOwn(METHODS, body.method)) {
      throw httpError(`method must be one of: ${Object.keys(METHODS).join(', ')}`, 400)
    }
    const method = body.method ? METHODS[body.method] : null
    const useKitchen = readFlag(body.useKitchen, 'useKitchen', true)
    // "Try another" names what was already shown.
    if (body.exclude !== undefined && (!Array.isArray(body.exclude) || body.exclude.length > 5)) throw httpError('exclude must be a list of at most 5 names', 400)
    const exclude = (body.exclude ?? []).map((name) => readText(name, 'exclude', 200)).filter(Boolean)
    const pantry = body.pantry ?? 'mostly'
    if (!PANTRY_RULES.includes(pantry)) throw httpError(`pantry must be one of: ${PANTRY_RULES.join(', ')}`, 400)
    const request = [
      `Dish: ${idea}`,
      `Servings: ${servings}`,
      // A slow cooker takes hours whatever the limit; the limit is the work.
      `Time limit: ${maxMinutes ? `${maxMinutes} minutes ${body.method === 'slow-cooker' ? 'of hands-on work' : 'in total'}` : 'none'}`,
      ...(method ? [`Method: ${method}`] : []),
      `Avoid: ${avoid || 'nothing'}`,
      `Pantry: ${useKitchen ? `${pantry} (${PANTRY_TEXT[pantry]})` : 'any (ignore the pantry)'}`,
      ...(exclude.length ? [`Make something different from: ${exclude.join('; ')}`] : [])
    ].join('\n')
    return aiService.createRecipe({ kitchen: useKitchen ? kitchen() : null, request })
  }

  // Ideas always read the kitchen: that is the question. Library ideas get
  // their slug when the name matches a recipe.
  async function ideas() {
    requireText()
    const { recipes } = recipeService.listRecipes({ limit: 200 })
    const bySlug = new Map(recipes.map((recipe) => [recipe.name.trim().toLowerCase(), recipe.slug]))
    const list = await aiService.suggestIdeas({ kitchen: kitchen() })
    return {
      ideas: list.map((idea) => {
        const slug = bySlug.get(idea.name.toLowerCase()) ?? null
        return { ...idea, library: slug !== null, slug }
      })
    }
  }

  // A plan for chosen days and meals, from the library first. It always reads
  // the kitchen and fills only empty slots; a swap answers one cell.
  async function plan(input) {
    requireText()
    if (!profileService) throw httpError('Meal planning is not available', 503)
    const slots = profileService.getMealSlots()
    const request = readPlanRequest(readBody(input), { slots, today: profileService.today() })
    const { entries } = mealPlanService.listEntries(planWindow(request.days))
    const taken = new Set(entries.map((entry) => `${entry.date}|${entry.slot}`))
    const cells = planCells(request, taken)
    if (!cells.length) throw httpError('Those meals are planned already; pick other days or meals', 400)
    const recipes = fittingRecipes(recipeService.listRecipes({ limit: 200 }).recipes, cells)
    const context = planContext({ request, cells, slots, pantry: pantryService.listItems(), recipes, entries, servings: defaultServings() })
    const answer = await aiService.planMeals(context)
    const meals = readPlanAnswer(answer, { cells, recipes, entries })
    if (!meals.length) throw httpError('Chef could not plan those meals; try again', 502)
    if (request.swap) return { meal: meals[0] }
    const filled = new Set(meals.map((meal) => `${meal.date}|${meal.slot}`))
    const open = cells.filter((cell) => !filled.has(`${cell.date}|${cell.slot}`))
    return { meals, open, note: answer.note, servings: defaultServings(), skipped: request.days.length * request.slots.length - cells.length }
  }

  async function change(input) {
    requireText()
    const body = readBody(input)
    const wish = readText(body.change, 'change', 500, { required: true })
    const useKitchen = readFlag(body.useKitchen, 'useKitchen', true)
    const { schema } = resolveRecipe(body.recipe)
    return aiService.changeRecipe({ kitchen: useKitchen ? kitchen() : null, recipe: schema, change: wish })
  }

  // Stored right away so it can be shown; unused pictures are swept after a
  // day like any image no recipe or inbox item uses.
  async function picture(input) {
    if (!aiService?.imageReady) throw httpError('Pictures need AI with AI_IMAGE_MODEL set', 503)
    const { schema } = resolveRecipe(readBody(input).recipe)
    const data = await aiService.makePicture(schema)
    try {
      return { image: recipeService.storeImageFile(data) }
    } catch {
      throw httpError('The AI service sent a picture that could not be read', 502)
    }
  }

  // The foods in a photo of a cupboard or fridge, for the user to review.
  async function pantryPhoto(buffer) {
    const photo = readPhoto(buffer)
    if (!aiService?.visionReady) throw httpError('Reading a pantry photo needs AI with a vision model, which is not set up', 503)
    const items = readPantryAnswer(await aiService.readPantryPhoto(photo), pantryService.matchFoods)
    if (!items.length) throw httpError('No food could be made out in that photo; try one closer up, with the labels showing', 422)
    return { items }
  }

  // An estimate only: the client saves it on the recipe when the user wants.
  async function calories(input) {
    requireText()
    const { schema } = resolveRecipe(readBody(input).recipe)
    const value = await aiService.estimateCalories(schema)
    if (value === null) throw httpError('Chef could not estimate the calories of this recipe; check its amounts and servings', 422)
    return { calories: value }
  }

  function save(input) {
    const body = readBody(input)
    const read = readRecipe(body.recipe)
    if (!read.object) throw httpError('recipe must be a schema.org Recipe', 400)
    const image = body.image === undefined || body.image === null ? null : body.image
    if (image !== null && typeof image !== 'string') throw httpError('image must be a picture path', 400)
    return importService.saveChefRecipe(read.object, { image })
  }

  return { ask, create, ideas, plan, change, picture, pantryPhoto, calories, save, kitchenSummary: kitchen }
}
