import { readJsonBody, readRequestBuffer, sendJson } from '../shared/http.js'
import { MAX_IMAGE_BYTES, MEDIA_PREFIX, resolveImage, sendImage } from './media.js'

const RECIPE_PATH = /^\/api\/recipes\/([a-z0-9-]+)$/
const IMAGE_PATH = /^\/api\/recipes\/([a-z0-9-]+)\/image$/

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
        sendJson(res, 201, { recipe: recipeService.createRecipe(await readJsonBody(req)) })
        return true
      }
      return methodNotAllowed(res)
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
