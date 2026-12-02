import { readJsonBody, sendJson } from '../shared/http.js'

const RECIPE_PATH = /^\/api\/recipes\/([a-z0-9-]+)$/

function methodNotAllowed(res) {
  sendJson(res, 405, { error: 'Method not allowed' })
  return true
}

export function createRecipeRoutes(recipeService) {
  async function handle(req, res, url) {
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
