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
import { sweepOrphanedImages } from './recipes/media.js'
import { createMealPlanService } from './meal-plan/service.js'
import { createMealPlanRoutes } from './meal-plan/routes.js'
import { createPantryService } from './pantry/service.js'
import { createPantryRoutes } from './pantry/routes.js'
import { createGroceryService } from './groceries/service.js'
import { createGroceryRoutes } from './groceries/routes.js'
import { createAiService } from './ai/service.js'
import { createImportService } from './imports/service.js'
import { createImportRoutes } from './imports/routes.js'
import { createChefService } from './chef/service.js'
import { createChefRoutes } from './chef/routes.js'
import { createBackupService } from './backup/service.js'
import { createBackupRoutes } from './backup/routes.js'
import { assertSameOriginWrite, sendJson } from './shared/http.js'
import { handleStaticClientRoute } from './shared/static-client.js'

// Builds the HTTP server for an open database. Feature routes are tried in
// order; each returns true when it handled the request. Add a feature by
// creating its service and routes here, and nowhere else.
export function createApp({ config, db, clientDist }) {
  const authRoutes = createAuthRoutes(createAuthService(db))
  const profileService = createProfileService(db)
  // Merging foods moves the references of every feature that keeps them.
  // These run only on request, after every service below exists.
  const ingredientService = createIngredientService(db, {
    reassignFood: (fromId, intoId) => {
      recipeService.reassignFood(fromId, intoId)
      pantryService.reassignFood(fromId, intoId)
      groceryService.reassignFood(fromId, intoId)
    },
    recipeCounts: () => recipeService.countRecipesByFood()
  })
  const dataDir = config.server.dataDir
  // Recipes do not depend on the profile; they get its clock for the cook log
  // and its setting for taking cooked amounts from the pantry (ADR 005).
  const pantryService = createPantryService(db, { ingredientService })
  const recipeService = createRecipeService(db, {
    ingredientService,
    pantryService,
    pantrySetting: () => profileService.getProfile().removeUsedFromPantry,
    dataDir,
    today: () => profileService.today()
  })
  const mealPlanService = createMealPlanService(db, { recipeService, profileService, pantryService })
  const groceryService = createGroceryService(db, {
    mealPlanService, recipeService, pantryService, ingredientService, profileService
  })
  const aiService = createAiService(config.ai)
  const importService = createImportService(db, {
    recipeService,
    aiService,
    allowPrivateNetwork: config.imports.allowPrivateNetwork
  })

  // Every feature that keeps image URLs adds a source here, so the sweep never
  // deletes an image something still shows.
  const imageReferenceSources = [
    () => recipeService.listImageUrls(),
    () => importService.listImageUrls()
  ]

  const featureRoutes = [
    authRoutes,
    createProfileRoutes(profileService),
    createIngredientRoutes(ingredientService),
    createRecipeRoutes(recipeService, { dataDir }),
    createImportRoutes(importService),
    createChefRoutes(createChefService({
      aiService, recipeService, pantryService, mealPlanService, importService, profileService,
      defaultServings: () => profileService.getProfile().defaultServings
    })),
    createMealPlanRoutes(mealPlanService),
    createPantryRoutes(pantryService),
    createGroceryRoutes(groceryService),
    createBackupRoutes(createBackupService(db, { dataDir }))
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

    if (req.method === 'GET' && url.pathname === '/api/version') {
      sendJson(res, 200, { version: config.version })
      return
    }

    for (const routes of featureRoutes) {
      if (await routes.handle(req, res, url, apiKey)) return
    }

    if (!isApi && handleStaticClientRoute(req, res, url, clientDist)) return

    sendJson(res, 404, { error: 'Not found' })
  }

  const server = http.createServer(async (req, res) => {
    try {
      await handle(req, res)
    } catch (error) {
      const status = error.statusCode || 500
      // Errors raised on purpose (a site that cannot be reached is 502) keep
      // their message; anything unexpected is logged and stays generic.
      const expected = Boolean(error.statusCode) && status !== 500
      if (!expected) console.error(error)

      // A second response would throw here and take the process down.
      if (res.headersSent) {
        res.destroy()
        return
      }

      sendJson(res, status, {
        error: expected ? error.message : 'Internal server error'
      })
    }
  })

  // Daily upkeep, run at startup and once a day by index.js: discarded inbox
  // items go first, so their images are unreferenced for the sweep.
  server.purgeInbox = () => importService.purgeDiscarded()

  // Deletes images no recipe or inbox item uses (after a grace period).
  server.sweepMedia = (options) => sweepOrphanedImages(
    dataDir,
    imageReferenceSources.flatMap((source) => source()),
    options
  )

  return server
}
