// The inbox and its import sources. instruction.md 7.1 and 7.2. Every import
// becomes an inbox item; approving one creates the recipe through the recipes
// service, with the same validation as a recipe typed by hand.
import { createInboxRepository } from '../db/repositories/inbox.js'
import { httpError } from '../shared/http.js'
import { decodeText, fetchRemote } from './fetch-page.js'
import { extractJsonLd, findRecipes } from './json-ld.js'
import { sniffImageType } from '../recipes/media.js'
import { recipeToDraft } from './schema-org.js'

const DISCARDED_DAYS = 30
const MAX_RECIPES_PER_IMPORT = 500
const MAX_DRAFT_BYTES = 512 * 1024
const PAGE_TYPES = ['text/html', 'application/xhtml+xml', 'application/ld+json', 'application/json']
const STATUSES = ['pending', 'discarded']
const MAX_TEXT_CHARS = 20000
const MAX_PHOTO_BYTES = 10 * 1024 * 1024

function toItem(row) {
  return {
    id: Number(row.id),
    sourceType: row.source_type,
    sourceUrl: row.source_url,
    status: row.status,
    draft: JSON.parse(row.draft),
    warnings: JSON.parse(row.warnings),
    image: row.image,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    discardedAt: row.discarded_at
  }
}

function canonicalUrl(value) {
  try {
    return typeof value === 'string' ? new URL(value).href : null
  } catch {
    return null
  }
}

// `aiService` structures pasted text and photos; without it those sources
// answer 503 like AI that is switched off.
export function createImportService(db, { recipeService, aiService = null, allowPrivateNetwork = false, fetch = fetchRemote }) {
  const inbox = createInboxRepository(db)

  function requireRow(id) {
    const row = Number.isSafeInteger(id) ? inbox.getById(id) : null
    if (!row) throw httpError('Inbox item not found', 404)
    return row
  }

  function duplicateWarnings(draft) {
    const sourceUrl = draft.sourceUrl
    const name = String(draft.name ?? '')
    const warnings = recipeService.findDuplicates({ sourceUrl, name })
      .map((recipe) => `Possibly a duplicate of the recipe "${recipe.name}"`)
    const normalizedName = name.replace(/\s+/g, ' ').trim().toLowerCase()
    for (const row of inbox.findPending({ sourceUrl, normalizedName })) {
      warnings.push(`Possibly a duplicate of the inbox item "${row.name}"`)
    }
    return warnings
  }

  function addItem({ sourceType, sourceUrl, draft, warnings, image = null }) {
    draft.sourceUrl = canonicalUrl(draft.sourceUrl)
    const all = [...warnings, ...duplicateWarnings(draft)]
    return toItem(inbox.insert({ sourceType, sourceUrl: canonicalUrl(sourceUrl), name: draft.name, draft, warnings: all, image }))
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
    return recipes.map((node) => {
      const { draft, warnings } = recipeToDraft(node)
      return addItem({ sourceType: 'json', sourceUrl: draft.sourceUrl, draft, warnings })
    })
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
  // 14.1). The picture must be one Platai stored.
  function importChefRecipe(node, { image = null } = {}) {
    if (!node || typeof node !== 'object' || Array.isArray(node)) throw httpError('recipe must be a schema.org Recipe', 400)
    if (image !== null && !recipeService.hasImageFile(image)) throw httpError('image must be a picture Platai stored', 400)
    const [recipe] = findRecipes(node)
    if (!recipe) throw httpError('No schema.org Recipe was found', 422)
    const { draft, warnings } = recipeToDraft(recipe)
    // Chef's calories are its own estimate, not printed on a recipe.
    if (draft.calories) draft.caloriesEstimated = true
    return addItem({ sourceType: 'chef', sourceUrl: null, draft, warnings, image })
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
    return addItem({ sourceType: 'url', sourceUrl: page.url, draft, warnings, image })
  }

  async function importText(value) {
    if (typeof value !== 'string' || !value.trim()) throw httpError('text is required', 400)
    if (value.length > MAX_TEXT_CHARS) throw httpError(`text must be at most ${MAX_TEXT_CHARS} characters`, 400)
    if (!aiService?.textReady) throw httpError('Text import needs AI, which is not set up', 503)
    const { draft, warnings } = recipeToDraft(await aiService.structureRecipeText(value.trim()))
    return addItem({ sourceType: 'text', sourceUrl: draft.sourceUrl, draft, warnings })
  }

  // The photo is read, not kept: a picture of a recipe card is not a dish.
  async function importPhoto(buffer) {
    if (!Buffer.isBuffer(buffer) || !buffer.length) throw httpError('A photo is required', 400)
    if (buffer.length > MAX_PHOTO_BYTES) throw httpError('The photo must be 10 MB or smaller', 413)
    const mediaType = sniffImageType(buffer)
    if (!mediaType) throw httpError('The photo must be a JPEG, PNG or WebP image', 400)
    if (!aiService?.visionReady) throw httpError('Photo import needs AI with a vision model, which is not set up', 503)
    const { draft, warnings } = recipeToDraft(await aiService.structureRecipePhoto({ data: buffer, mediaType }))
    return addItem({ sourceType: 'photo', sourceUrl: draft.sourceUrl, draft, warnings })
  }

  function listItems({ status = 'pending' } = {}) {
    if (!STATUSES.includes(status)) throw httpError(`status must be one of: ${STATUSES.join(', ')}`, 400)
    return inbox.list(status).map(toItem)
  }

  function getItem(id) {
    return toItem(requireRow(id))
  }

  // The draft is checked for shape only; approving validates it in full.
  function updateItem(id, changes) {
    requireRow(id)
    const update = {}
    if (changes.draft !== undefined) {
      const { draft } = changes
      if (!draft || typeof draft !== 'object' || Array.isArray(draft)) throw httpError('draft must be an object', 400)
      if (Buffer.byteLength(JSON.stringify(draft)) > MAX_DRAFT_BYTES) throw httpError('draft is too large', 400)
      update.draft = draft
      update.name = typeof draft.name === 'string' && draft.name.trim() ? draft.name.trim().slice(0, 200) : undefined
    }
    if (changes.status !== undefined) {
      if (!STATUSES.includes(changes.status)) throw httpError(`status must be one of: ${STATUSES.join(', ')}`, 400)
      update.status = changes.status
    }
    // A picture Platai stored (such as one Chef made), or null to remove it.
    if (changes.image !== undefined) {
      if (changes.image !== null && (typeof changes.image !== 'string' || !recipeService.hasImageFile(changes.image))) {
        throw httpError('image must be a picture Platai stored, or null', 400)
      }
      update.image = changes.image
    }
    return toItem(inbox.update(id, update))
  }

  function discardItem(id) {
    requireRow(id)
    inbox.update(id, { status: 'discarded' })
  }

  function approveItem(id) {
    const item = toItem(requireRow(id))
    const recipe = recipeService.createRecipe(item.draft, { image: item.image })
    inbox.remove(id)
    return recipe
  }

  function purgeDiscarded() {
    return inbox.purgeDiscarded(DISCARDED_DAYS)
  }

  return {
    importJson,
    importChefRecipe,
    importUrl,
    importText,
    importPhoto,
    listItems,
    getItem,
    updateItem,
    discardItem,
    approveItem,
    purgeDiscarded,
    listImageUrls: () => inbox.listImages()
  }
}
