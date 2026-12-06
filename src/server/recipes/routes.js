import { httpError, readJsonBody, readRequestBuffer, sendJson } from '../shared/http.js'
import { MAX_IMAGE_BYTES, MEDIA_PREFIX, resolveImage, sendImage } from './media.js'

const RECIPE_PATH = /^\/api\/recipes\/([a-z0-9-]+)$/
const IMAGE_PATH = /^\/api\/recipes\/([a-z0-9-]+)\/image$/
const EXPORT_PATH = /^\/api\/recipes\/([a-z0-9-]+)\/export$/
const COOKED_PATH = /^\/api\/recipes\/([a-z0-9-]+)\/cooked$/
const COOK_LOG_ENTRY_PATH = /^\/api\/cook-log\/(\d+)$/

// Image URLs in an export are absolute, on the address the client used.
function exportOptions(req, url) {
  const proto = req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http'
  const host = req.headers.host
  return {
    notes: url.searchParams.get('notes') === '1',
    baseUrl: host && /^[\w.:[\]-]+$/.test(host) ? `${proto}://${host}` : undefined
  }
}

function methodNotAllowed(res) {
  sendJson(res, 405, { error: 'Method not allowed' })
  return true
}

export function createRecipeRoutes(recipeService, { dataDir } = {}) {
  function handleMedia(req, res, url) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return methodNotAllowed(res)
    const filePath = resolveImage(dataDir, url.pathname)
    if (!filePath) {
      sendJson(res, 404, { error: 'Not found' })
      return true
    }
    sendImage(res, filePath, req.method)
    return true
  }

  async function handleImage(req, res, slug) {
    if (req.method === 'POST') {
      const buffer = await readRequestBuffer(req, { maxBytes: MAX_IMAGE_BYTES, tooLargeMessage: 'Image must be 10 MB or smaller' })
      sendJson(res, 200, { recipe: recipeService.setImage(slug, buffer) })
      return true
    }
    if (req.method === 'DELETE') {
      sendJson(res, 200, { recipe: recipeService.removeImage(slug) })
      return true
    }
    return methodNotAllowed(res)
  }

  async function handle(req, res, url) {
    if (url.pathname.startsWith(MEDIA_PREFIX)) return handleMedia(req, res, url)

    if (url.pathname === '/api/recipes') {
      if (req.method === 'GET') {
        sendJson(res, 200, recipeService.listRecipes(Object.fromEntries(url.searchParams)))
        return true
      }
      if (req.method === 'POST') {
        // `image` may name a picture Platai already stored, such as an
        // import's, so a new recipe needs no upload for it.
        const { image, ...input } = await readJsonBody(req)
        if (image !== undefined && image !== null && (typeof image !== 'string' || !recipeService.hasImageFile(image))) {
          throw httpError('image must be a picture Platai stored', 400)
        }
        sendJson(res, 201, { recipe: recipeService.createRecipe(input, { image: image ?? null }) })
        return true
      }
      return methodNotAllowed(res)
    }

    if (url.pathname === '/api/recipes/export') {
      if (req.method !== 'GET') return methodNotAllowed(res)
      const recipes = recipeService.exportLibrary({
        ...exportOptions(req, url),
        includeArchived: url.searchParams.get('archived') === '1'
      })
      const date = new Date().toISOString().slice(0, 10)
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Content-Disposition': `attachment; filename="platai-recipes-${date}.json"`,
        'Cache-Control': 'no-store'
      })
      res.end(JSON.stringify(recipes, null, 2))
      return true
    }

    const exported = EXPORT_PATH.exec(url.pathname)
    if (exported) {
      if (req.method !== 'GET') return methodNotAllowed(res)
      sendJson(res, 200, recipeService.exportRecipe(exported[1], exportOptions(req, url)))
      return true
    }

    if (url.pathname === '/api/cook-log') {
      if (req.method !== 'GET') return methodNotAllowed(res)
      sendJson(res, 200, recipeService.listCookLog(Object.fromEntries(url.searchParams)))
      return true
    }

    const logEntry = COOK_LOG_ENTRY_PATH.exec(url.pathname)
    if (logEntry) {
      if (req.method !== 'DELETE') return methodNotAllowed(res)
      recipeService.deleteCookLogEntry(Number(logEntry[1]))
      res.writeHead(204)
      res.end()
      return true
    }

    const cooked = COOKED_PATH.exec(url.pathname)
    if (cooked) {
      if (req.method !== 'POST') return methodNotAllowed(res)
      sendJson(res, 201, recipeService.cook(cooked[1], await readJsonBody(req)))
      return true
    }

    const image = IMAGE_PATH.exec(url.pathname)
    if (image) return handleImage(req, res, image[1])

    const match = RECIPE_PATH.exec(url.pathname)
    if (!match) return false
    const slug = match[1]

    if (req.method === 'GET') {
      sendJson(res, 200, { recipe: recipeService.getRecipe(slug) })
      return true
    }
    if (req.method === 'PATCH') {
      sendJson(res, 200, { recipe: recipeService.updateRecipe(slug, await readJsonBody(req)) })
      return true
    }
    if (req.method === 'DELETE') {
      recipeService.deleteRecipe(slug)
      res.writeHead(204)
      res.end()
      return true
    }
    return methodNotAllowed(res)
  }

  return { handle }
}
