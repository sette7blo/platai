import { readJsonBody, sendJson } from '../shared/http.js'

export function createChefRoutes(chefService) {
  async function handle(req, res, url) {
    if (url.pathname !== '/api/chef') return false
    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'Method not allowed' })
      return true
    }
    sendJson(res, 200, await chefService.ask(await readJsonBody(req)))
    return true
  }
  return { handle }
}
