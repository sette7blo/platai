import { readJsonBody, sendJson } from '../shared/http.js'

const TEMPLATE_PATH = /^\/api\/plan\/templates\/(\d+)$/
const APPLY_PATH = /^\/api\/plan\/templates\/(\d+)\/apply$/

function methodNotAllowed(res) {
  sendJson(res, 405, { error: 'Method not allowed' })
  return true
}

// /api/plan/templates and below; returns false for any other path.
export async function handleTemplateRoute(mealPlanService, req, res, url) {
  if (url.pathname === '/api/plan/templates') {
    if (req.method === 'GET') {
      sendJson(res, 200, mealPlanService.listTemplates())
      return true
    }
    if (req.method === 'POST') {
      sendJson(res, 201, { template: mealPlanService.saveTemplate(await readJsonBody(req)) })
      return true
    }
    return methodNotAllowed(res)
  }

  const apply = APPLY_PATH.exec(url.pathname)
  if (apply) {
    if (req.method !== 'POST') return methodNotAllowed(res)
    sendJson(res, 200, mealPlanService.applyTemplate(Number(apply[1]), await readJsonBody(req)))
    return true
  }

  const match = TEMPLATE_PATH.exec(url.pathname)
  if (!match) return false
  const id = Number(match[1])
  if (req.method === 'GET') {
    sendJson(res, 200, { template: mealPlanService.getTemplate(id) })
    return true
  }
  if (req.method === 'PATCH') {
    sendJson(res, 200, { template: mealPlanService.renameTemplate(id, await readJsonBody(req)) })
    return true
  }
  if (req.method === 'DELETE') {
    mealPlanService.deleteTemplate(id)
    res.writeHead(204)
    res.end()
    return true
  }
  return methodNotAllowed(res)
}
