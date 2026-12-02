import http from 'node:http'

import { getCapabilities } from './config/capabilities.js'
import { createAuthService } from './auth/service.js'
import { createAuthRoutes } from './auth/routes.js'
import { createProfileService } from './profile/service.js'
import { createProfileRoutes } from './profile/routes.js'
import { createIngredientService } from './ingredients/service.js'
import { createIngredientRoutes } from './ingredients/routes.js'
import { createRecipeService } from './recipes/service.js'
import { createRecipeRoutes } from './recipes/routes.js'
import { assertSameOriginWrite, sendJson } from './shared/http.js'
import { handleStaticClientRoute } from './shared/static-client.js'

// Builds the HTTP server for an open database. Feature routes are tried in
// order; each returns true when it handled the request. Add a feature by
// creating its service and routes here, and nowhere else.
export function createApp({ config, db, clientDist }) {
  const authRoutes = createAuthRoutes(createAuthService(db))
  const profileService = createProfileService(db)
  const ingredientService = createIngredientService(db)
  const recipeService = createRecipeService(db, { ingredientService })

  const featureRoutes = [
    authRoutes,
    createProfileRoutes(profileService),
    createIngredientRoutes(ingredientService),
    createRecipeRoutes(recipeService)
  ]

  async function handle(req, res) {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`)
    const isApi = url.pathname.startsWith('/api/')

    if (isApi) assertSameOriginWrite(req)
    const apiKey = isApi ? authRoutes.authenticate(req) : null

    if (req.method === 'GET' && url.pathname === '/api/capabilities') {
      sendJson(res, 200, getCapabilities(config))
      return
    }

    for (const routes of featureRoutes) {
      if (await routes.handle(req, res, url, apiKey)) return
    }

    if (!isApi && handleStaticClientRoute(req, res, url, clientDist)) return

    sendJson(res, 404, { error: 'Not found' })
  }

  return http.createServer(async (req, res) => {
    try {
      await handle(req, res)
    } catch (error) {
      const status = error.statusCode || 500
      if (status >= 500) console.error(error)

      // A second response would throw here and take the process down.
      if (res.headersSent) {
        res.destroy()
        return
      }

      sendJson(res, status, {
        error: status >= 500 ? 'Internal server error' : error.message
      })
    }
  })
}
