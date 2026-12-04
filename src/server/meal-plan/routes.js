import { readJsonBody, sendJson } from '../shared/http.js'
import { handleTemplateRoute } from './template-routes.js'

const ENTRY_PATH = /^\/api\/plan\/(\d+)$/
const COPY_PATH = /^\/api\/plan\/(\d+)\/copy$/
const COOKED_PATH = /^\/api\/plan\/(\d+)\/cooked$/

function methodNotAllowed(res) {
  sendJson(res, 405, { error: 'Method not allowed' })
  return true
}

export function createMealPlanRoutes(mealPlanService) {
  async function handle(req, res, url) {
    if (url.pathname === '/api/today') {
      if (req.method !== 'GET') return methodNotAllowed(res)
      sendJson(res, 200, mealPlanService.getToday())
      return true
    }

    if (url.pathname === '/api/plan') {
      if (req.method === 'GET') {
        const from = url.searchParams.get('from') ?? undefined
        const to = url.searchParams.get('to') ?? undefined
        sendJson(res, 200, mealPlanService.listEntries({ from, to }))
        return true
      }
      if (req.method === 'POST') {
        sendJson(res, 201, { entry: mealPlanService.createEntry(await readJsonBody(req)) })
        return true
      }
      return methodNotAllowed(res)
    }

    if (url.pathname.startsWith('/api/plan/templates')) {
      if (await handleTemplateRoute(mealPlanService, req, res, url)) return true
    }

    if (url.pathname === '/api/plan/suggest') {
      if (req.method !== 'POST') return methodNotAllowed(res)
      sendJson(res, 200, mealPlanService.suggest(await readJsonBody(req)))
      return true
    }

    if (url.pathname === '/api/plan/batch') {
      if (req.method !== 'POST') return methodNotAllowed(res)
      sendJson(res, 201, mealPlanService.addEntries(await readJsonBody(req)))
      return true
    }

    if (url.pathname === '/api/plan/clear') {
      if (req.method !== 'POST') return methodNotAllowed(res)
      sendJson(res, 200, mealPlanService.clearRange(await readJsonBody(req)))
      return true
    }

    const copy = COPY_PATH.exec(url.pathname)
    if (copy) {
      if (req.method !== 'POST') return methodNotAllowed(res)
      sendJson(res, 201, { entry: mealPlanService.copyEntry(Number(copy[1]), await readJsonBody(req)) })
      return true
    }

    const cooked = COOKED_PATH.exec(url.pathname)
    if (cooked) {
      if (req.method !== 'POST') return methodNotAllowed(res)
      sendJson(res, 201, mealPlanService.markCooked(Number(cooked[1]), await readJsonBody(req)))
      return true
    }

    const match = ENTRY_PATH.exec(url.pathname)
    if (!match) return false
    const id = Number(match[1])
    if (req.method === 'GET') {
      sendJson(res, 200, { entry: mealPlanService.getEntry(id) })
      return true
    }
    if (req.method === 'PATCH') {
      sendJson(res, 200, { entry: mealPlanService.updateEntry(id, await readJsonBody(req)) })
      return true
    }
    if (req.method === 'DELETE') {
      mealPlanService.deleteEntry(id)
      res.writeHead(204)
      res.end()
      return true
    }
    return methodNotAllowed(res)
  }

  return { handle }
}
