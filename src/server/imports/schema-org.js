// schema.org Recipe node -> recipe draft (the shape POST /api/recipes takes).
// Imported data is untrusted: everything is converted to plain text and cut
// to the recipe limits; approving the draft validates it again.
import { parseIngredientLine } from '../ingredients/parse.js'
import { plainText } from './html-text.js'
import { stepsMinutes } from './step-times.js'

const LIMITS = { name: 200, description: 2000, yieldText: 100, cuisine: 60, sourceName: 200, notes: 5000, ingredients: 100, line: 300, steps: 60, step: 2000, group: 100, tags: 20, tag: 30 }

const CATEGORY_WORDS = [
  ['breakfast', ['breakfast', 'brunch']],
  ['main', ['main', 'main course', 'main dish', 'dinner', 'lunch', 'entree', 'entrée', 'supper']],
  ['side', ['side', 'side dish', 'sides']],
  ['soup', ['soup', 'soups', 'stew', 'stews']],
  ['salad', ['salad', 'salads']],
  ['dessert', ['dessert', 'desserts', 'sweets', 'pudding']],
  ['snack', ['snack', 'snacks', 'appetizer', 'appetizers', 'starter', 'starters']],
  ['drink', ['drink', 'drinks', 'beverage', 'beverages', 'cocktail', 'cocktails', 'smoothie']],
  ['sauce', ['sauce', 'sauces', 'condiment', 'dressing', 'dip']],
  ['baking', ['baking', 'bread', 'breads', 'cake', 'cakes', 'cookies', 'baked goods', 'pastry']]
]

const text = (value, max) => plainText(value).slice(0, max)
const list = (value) => (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value])

// "PT1H30M", "P0DT1H30M", "PT90M"; a plain number is minutes.
export function parseDuration(value) {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return Math.round(value)
  if (typeof value !== 'string') return null
  const match = /^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i.exec(value.trim())
  if (!match || value.trim().toUpperCase() === 'P' || value.trim().toUpperCase() === 'PT') {
    return /^\d+$/.test(value.trim()) ? Number(value.trim()) : null
  }
  const [, days = 0, hours = 0, minutes = 0, seconds = 0] = match
  const total = Math.round(Number(days) * 1440 + Number(hours) * 60 + Number(minutes) + Number(seconds) / 60)
  return total <= 10000 ? total : null
}

// schema.org NutritionInformation calories, per serving: "350 calories",
// "350 kcal", 350, "1470 kJ".
export function parseCalories(nutrition) {
  const node = list(nutrition)[0]
  const value = node && typeof node === 'object' ? node.calories : null
  const raw = typeof value === 'number' ? String(value) : typeof value === 'string' ? value : ''
  const match = /(\d+(?:[.,]\d+)?)\s*(kj|kilojoules?)?/i.exec(raw)
  if (!match) return null
  const amount = Number(match[1].replace(',', '.')) / (match[2] ? 4.184 : 1)
  const calories = Math.round(amount)
  return calories >= 1 && calories <= 5000 ? calories : null
}

// recipeYield as "4", 4, "4 servings", ["4", "4 loaves"], "Makes 24 cookies", "6-8".
export function parseYield(value) {
  let servings = null
  let yieldText = null
  for (const item of list(value)) {
    const raw = typeof item === 'number' ? String(item) : plainText(item)
    const number = /(\d+(?:[.,]\d+)?)/.exec(raw)
    if (servings === null && number) {
      const parsed = Number(number[1].replace(',', '.'))
      if (parsed > 0 && parsed <= 1000) servings = parsed
    }
    const words = raw.replace(/[\d.,\s-]+/g, ' ').replace(/\b(?:servings?|serves|people|persons?|portions?|makes|yields?)\b/gi, '').trim()
    if (!yieldText && words) yieldText = raw.slice(0, LIMITS.yieldText)
  }
  return { servings, yieldText }
}

export function mapCategory(value) {
  for (const item of list(value)) {
    const word = plainText(item).toLowerCase()
    for (const [category, words] of CATEGORY_WORDS) {
      if (words.includes(word)) return category
    }
  }
  return 'other'
}

function steps(value, group = null, depth = 0) {
  if (depth > 4) return []
  if (typeof value === 'string') {
    return plainText(value, { keepLines: true }).split('\n').map((line) => ({ group, text: line }))
  }
  const result = []
  for (const item of list(value)) {
    if (typeof item === 'string') {
      result.push(...steps(item, group, depth + 1))
    } else if (item && typeof item === 'object') {
      const types = list(item['@type'])
      if (types.includes('HowToSection') || item.itemListElement) {
        const name = text(item.name, LIMITS.group) || group
        result.push(...steps(item.itemListElement, name, depth + 1))
      } else {
        const body = plainText(item.text ?? item.name ?? '')
        if (body) result.push({ group, text: body })
      }
    }
  }
  return result
}

function tags(keywords) {
  const words = list(keywords).flatMap((item) => plainText(item).split(','))
  const result = new Set()
  for (const word of words) {
    const tag = word.trim().toLowerCase()
    if (tag && tag.length <= LIMITS.tag) result.add(tag)
  }
  return [...result].slice(0, LIMITS.tags)
}

// May be relative to the page; the importer resolves and checks it.
function imageUrl(value) {
  for (const item of list(value)) {
    const candidate = typeof item === 'string' ? item : item?.url ?? item?.contentUrl
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim()
  }
  return null
}

function sourceName(node, sourceUrl) {
  const publisher = list(node.publisher)[0]
  const name = text(publisher?.name ?? '', LIMITS.sourceName)
  if (name) return name
  try {
    return sourceUrl ? new URL(sourceUrl).hostname.replace(/^www\./, '') : null
  } catch {
    return null
  }
}

function fromPlatai(node, draft) {
  const p = node.platai
  const keep = (field) => { if (p[field] !== undefined && p[field] !== null) draft[field] = p[field] }
  for (const field of ['servings', 'yieldText', 'prepMinutes', 'cookMinutes', 'totalMinutes', 'calories', 'caloriesEstimated', 'category', 'tags', 'rating', 'favourite', 'sourceName', 'notes']) keep(field)
  if (Array.isArray(p.ingredients)) draft.ingredients = p.ingredients
  if (Array.isArray(p.steps)) draft.steps = p.steps
  return draft
}

// A recipe that gives no cooking time gets the times its steps name, added
// up; one without a prep time gets the AI's estimate when an AI read it.
// Either is flagged for the review. The total follows from the two.
function estimateTimes(node, draft, warnings) {
  if (draft.cookMinutes === null && draft.totalMinutes === null) {
    const counted = stepsMinutes(draft.steps)
    if (counted) {
      draft.cookMinutes = counted.minutes
      warnings.push(`Cook time added up from the steps (${counted.minutes} min${counted.pressure ? ', with about 10 to come up to pressure' : ''}); check it`)
    }
  }
  if (draft.prepMinutes === null && draft.totalMinutes === null) {
    const estimate = parseDuration(node.estimatedPrepTime)
    if (estimate) {
      draft.prepMinutes = Math.min(estimate, 240)
      warnings.push(`Prep time estimated (${draft.prepMinutes} min); check it`)
    }
  }
}

// Returns { draft, warnings, imageUrl }.
export function recipeToDraft(node, { sourceUrl = null } = {}) {
  const warnings = []
  const url = sourceUrl || (typeof node.url === 'string' && /^https?:\/\//i.test(node.url) ? node.url : null)
  const { servings, yieldText } = parseYield(node.recipeYield)
  const draft = {
    name: text(node.name, LIMITS.name) || 'Untitled recipe',
    description: text(node.description, LIMITS.description) || null,
    servings: servings ?? 4,
    yieldText,
    prepMinutes: parseDuration(node.prepTime),
    cookMinutes: parseDuration(node.cookTime),
    totalMinutes: parseDuration(node.totalTime),
    calories: parseCalories(node.nutrition),
    caloriesEstimated: false,
    category: mapCategory(node.recipeCategory),
    cuisine: text(list(node.recipeCuisine)[0] ?? '', LIMITS.cuisine) || null,
    tags: tags(node.keywords),
    sourceUrl: url,
    sourceName: sourceName(node, url),
    ingredients: list(node.recipeIngredient ?? node.ingredients)
      .map((line) => text(line, LIMITS.line)).filter(Boolean)
      .map((line) => ({ group: null, ...parseIngredientLine(line) })),
    steps: steps(node.recipeInstructions).map((step) => ({ group: step.group, text: step.text.slice(0, LIMITS.step) }))
  }
  // A Platai export carries structured lines; a line without a food there is
  // a deliberate note, not a parsing failure.
  const isPlatai = Boolean(node.platai && typeof node.platai === 'object' && !Array.isArray(node.platai))
  if (isPlatai) fromPlatai(node, draft)

  if (!isPlatai) estimateTimes(node, draft, warnings)

  if (!text(node.name, LIMITS.name)) warnings.push('The recipe has no name')
  if (draft.ingredients.length > LIMITS.ingredients) {
    warnings.push(`Only the first ${LIMITS.ingredients} of ${draft.ingredients.length} ingredient lines were kept`)
    draft.ingredients = draft.ingredients.slice(0, LIMITS.ingredients)
  }
  if (draft.steps.length > LIMITS.steps) {
    warnings.push(`Only the first ${LIMITS.steps} of ${draft.steps.length} steps were kept`)
    draft.steps = draft.steps.slice(0, LIMITS.steps)
  }
  const unparsed = isPlatai ? 0 : draft.ingredients.filter((line) => !line.food).length
  if (unparsed) warnings.push(`${unparsed} ingredient line${unparsed === 1 ? '' : 's'} could not be parsed`)
  if (!draft.ingredients.length) warnings.push('The recipe has no ingredients')
  if (!draft.steps.length) warnings.push('The recipe has no steps')

  return { draft, warnings, imageUrl: imageUrl(node.image) }
}
