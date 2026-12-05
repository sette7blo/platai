import { readJsonBody, sendJson } from '../shared/http.js'

export function createChefRoutes(chefService) {
  const actions = {
    '/api/chef': (body) => chefService.ask(body),
    '/api/chef/create': (body) => chefService.create(body),
    '/api/chef/ideas': () => chefService.ideas(),
    '/api/chef/plan': (body) => chefService.plan(body),
    '/api/chef/change': (body) => chefService.change(body),
    '/api/chef/picture': (body) => chefService.picture(body)
  }

  async function handle(req, res, url) {
    const action = actions[url.pathname]
    const saving = url.pathname === '/api/chef/save'
    if (!action && !saving) return false
    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'Method not allowed' })
      return true
    }
    const body = await readJsonBody(req)
    if (saving) sendJson(res, 201, { item: chefService.save(body) })
    else sendJson(res, 200, await action(body))
    return true
  }

  return { handle }
}
