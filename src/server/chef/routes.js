import { readJsonBody, readRequestBuffer, sendJson } from '../shared/http.js'
import { MAX_PHOTO_BYTES } from './pantry-photo.js'

export function createChefRoutes(chefService) {
  const actions = {
    '/api/chef': (body) => chefService.ask(body),
    '/api/chef/create': (body) => chefService.create(body),
    '/api/chef/ideas': () => chefService.ideas(),
    '/api/chef/plan': (body) => chefService.plan(body),
    '/api/chef/change': (body) => chefService.change(body),
    '/api/chef/picture': (body) => chefService.picture(body),
    '/api/chef/calories': (body) => chefService.calories(body)
  }

  async function handle(req, res, url) {
    if (url.pathname === '/api/chef/pantry-photo') {
      if (req.method !== 'POST') {
        sendJson(res, 405, { error: 'Method not allowed' })
        return true
      }
      const buffer = await readRequestBuffer(req, { maxBytes: MAX_PHOTO_BYTES, tooLargeMessage: 'The photo must be 10 MB or smaller' })
      sendJson(res, 200, await chefService.pantryPhoto(buffer))
      return true
    }
    const action = actions[url.pathname]
    const saving = url.pathname === '/api/chef/save'
    if (!action && !saving) return false
    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'Method not allowed' })
      return true
    }
    const body = await readJsonBody(req)
    if (saving) sendJson(res, 201, { recipe: chefService.save(body) })
    else sendJson(res, 200, await action(body))
    return true
  }

  return { handle }
}
