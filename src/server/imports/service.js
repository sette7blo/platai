// Imports (instruction.md 7). A link, text or photo becomes a draft for the
// user to finish in the recipe editor: nothing is stored but its picture,
// which the media sweep removes when no recipe takes it. A JSON import and a
// recipe Chef wrote are added to the library at once, through the recipes
// service, with the same validation as a recipe typed by hand.
import { httpError } from '../shared/http.js'
import { decodeText, fetchRemote } from './fetch-page.js'
import { extractJsonLd, findRecipes } from './json-ld.js'
import { sniffImageType } from '../recipes/media.js'
import { recipeToDraft } from './schema-org.js'

const MAX_RECIPES_PER_IMPORT = 500
const PAGE_TYPES = ['text/html', 'application/xhtml+xml', 'application/ld+json', 'application/json']
const MAX_TEXT_CHARS = 20000
const MAX_PHOTO_BYTES = 10 * 1024 * 1024

function canonicalUrl(value) {
  try {
    return typeof value === 'string' ? new URL(value).href : null
  } catch {
    return null
  }
}

// `aiService` structures pasted text and photos; without it those sources
// answer 503 like AI that is switched off.
export function createImportService({ recipeService, aiService = null, allowPrivateNetwork = false, fetch = fetchRemote }) {
  function duplicateWarnings(draft) {
    const names = recipeService.findDuplicates({ sourceUrl: draft.sourceUrl, name: String(draft.name ?? '') }).map((recipe) => recipe.name)
    return [...new Set(names)].map((name) => `Possibly a duplicate of your recipe "${name}"`)
  }

  // A draft for the editor, with every warning the user should see first.
  function toDraft({ sourceType, sourceUrl, draft, warnings, image = null }) {
    draft.sourceUrl = canonicalUrl(draft.sourceUrl)
    return { sourceType, sourceUrl: canonicalUrl(sourceUrl), draft, warnings: [...warnings, ...duplicateWarnings(draft)], image }
  }

  // A recipe that cannot be added (a validation error) is reported, not
  // fatal: the others in the file are still added.
  function addRecipe(draft, options) {
    const warnings = duplicateWarnings(draft)
    const recipe = recipeService.createRecipe(draft, options)
    return { slug: recipe.slug, name: recipe.name, totalMinutes: recipe.totalMinutes, warnings }
  }

  function importJson(json) {
    let data = json
    if (typeof json === 'string') {
      try {
        data = JSON.parse(json)
      } catch {
        throw httpError('json is not valid JSON', 400)
      }
    }
    if (!data || typeof data !== 'object') throw httpError('json must be a schema.org Recipe, a list of them, or a Platai export', 400)
    const recipes = findRecipes(data)
    if (!recipes.length) throw httpError('No schema.org Recipe was found in the JSON', 422)
    if (recipes.length > MAX_RECIPES_PER_IMPORT) throw httpError(`At most ${MAX_RECIPES_PER_IMPORT} recipes can be imported at once`, 422)
    const added = []
    const skipped = []
    for (const node of recipes) {
      const { draft, warnings } = recipeToDraft(node)
      draft.sourceUrl = canonicalUrl(draft.sourceUrl)
      try {
        const recipe = addRecipe(draft)
        added.push({ ...recipe, warnings: [...warnings, ...recipe.warnings] })
      } catch (error) {
        if (!error.statusCode) throw error
        skipped.push({ name: String(draft.name ?? '').trim() || 'A recipe without a name', error: error.message })
      }
    }
    return { recipes: added, skipped }
  }

  // Image problems become a warning; they never stop the import.
  async function downloadImage(imageUrl, warnings) {
    if (!imageUrl) return null
    try {
      const image = await fetch(imageUrl, { allowPrivateNetwork, contentTypes: ['image/'], accept: 'image/*', maxBytes: 10 * 1024 * 1024 })
      return recipeService.storeImageFile(image.body)
    } catch {
      warnings.push('The recipe image could not be downloaded')
      return null
    }
  }

  // A recipe Chef wrote, with its picture when one was made (instruction.md
  // 14.1), added to the library. The picture must be one Platai stored.
  function saveChefRecipe(node, { image = null } = {}) {
    if (!node || typeof node !== 'object' || Array.isArray(node)) throw httpError('recipe must be a schema.org Recipe', 400)
    if (image !== null && !recipeService.hasImageFile(image)) throw httpError('image must be a picture Platai stored', 400)
    const [recipe] = findRecipes(node)
    if (!recipe) throw httpError('No schema.org Recipe was found', 422)
    const { draft } = recipeToDraft(recipe)
    // Chef's calories are its own estimate, not printed on a recipe.
    if (draft.calories) draft.caloriesEstimated = true
    return addRecipe(draft, { image })
  }

  async function importUrl(value) {
    if (typeof value !== 'string' || !value.trim()) throw httpError('url is required', 400)
    const page = await fetch(value.trim(), {
      allowPrivateNetwork,
      contentTypes: PAGE_TYPES,
      accept: 'text/html,application/xhtml+xml,application/ld+json;q=0.9,*/*;q=0.5'
    })
    const text = decodeText(page.body, page.charset)
    let blocks
    if (page.contentType.endsWith('json')) {
      try {
        blocks = [JSON.parse(text)]
      } catch {
        blocks = []
      }
    } else {
      blocks = extractJsonLd(text)
    }
    const [node] = findRecipes(blocks)
    if (!node) throw httpError('No recipe data was found on that page', 422)
    const { draft, warnings, imageUrl } = recipeToDraft(node, { sourceUrl: page.url })
    let resolvedImage = null
    try {
      resolvedImage = imageUrl ? new URL(imageUrl, page.url).href : null
    } catch {
      warnings.push('The recipe image could not be downloaded')
    }
    const image = await downloadImage(resolvedImage, warnings)
    return toDraft({ sourceType: 'url', sourceUrl: page.url, draft, warnings, image })
  }

  async function importText(value) {
    if (typeof value !== 'string' || !value.trim()) throw httpError('text is required', 400)
    if (value.length > MAX_TEXT_CHARS) throw httpError(`text must be at most ${MAX_TEXT_CHARS} characters`, 400)
    if (!aiService?.textReady) throw httpError('Text import needs AI, which is not set up', 503)
    const { draft, warnings } = recipeToDraft(await aiService.structureRecipeText(value.trim()))
    return toDraft({ sourceType: 'text', sourceUrl: draft.sourceUrl, draft, warnings })
  }

  // The photo is read, not kept: a picture of a recipe card is not a dish.
  async function importPhoto(buffer) {
    if (!Buffer.isBuffer(buffer) || !buffer.length) throw httpError('A photo is required', 400)
    if (buffer.length > MAX_PHOTO_BYTES) throw httpError('The photo must be 10 MB or smaller', 413)
    const mediaType = sniffImageType(buffer)
    if (!mediaType) throw httpError('The photo must be a JPEG, PNG or WebP image', 400)
    if (!aiService?.visionReady) throw httpError('Photo import needs AI with a vision model, which is not set up', 503)
    const { draft, warnings } = recipeToDraft(await aiService.structureRecipePhoto({ data: buffer, mediaType }))
    return toDraft({ sourceType: 'photo', sourceUrl: draft.sourceUrl, draft, warnings })
  }

  return {
    importJson,
    saveChefRecipe,
    importUrl,
    importText,
    importPhoto
  }
}
