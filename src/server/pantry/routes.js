import { readJsonBody, sendJson } from '../shared/http.js'
import { readStapleFilter } from './validation.js'

const ITEM_PATH = /^\/api\/pantry\/(\d+)$/

function methodNotAllowed(res) {
  sendJson(res, 405, { error: 'Method not allowed' })
  return true
}

export function createPantryRoutes(pantryService) {
  async function handle(req, res, url) {
    if (url.pathname === '/api/pantry') {
      if (req.method === 'GET') {
        const items = pantryService.listItems({
          q: url.searchParams.get('q') ?? undefined,
          staple: readStapleFilter(url.searchParams.get('staple'))
        })
        sendJson(res, 200, { items })
        return true
      }
      if (req.method === 'POST') {
        const { item, created } = pantryService.addItem(await readJsonBody(req))
        sendJson(res, created ? 201 : 200, { item })
        return true
      }
      return methodNotAllowed(res)
    }

    if (url.pathname === '/api/pantry/batch') {
      if (req.method !== 'POST') return methodNotAllowed(res)
      sendJson(res, 201, pantryService.addItems(await readJsonBody(req)))
      return true
    }
    if (url.pathname === '/api/pantry/remove') {
      if (req.method !== 'POST') return methodNotAllowed(res)
      sendJson(res, 200, pantryService.removeItems(await readJsonBody(req)))
      return true
    }
    if (url.pathname === '/api/pantry/clear') {
      if (req.method !== 'POST') return methodNotAllowed(res)
      sendJson(res, 200, pantryService.clearItems(await readJsonBody(req)))
      return true
    }

    const match = ITEM_PATH.exec(url.pathname)
    if (!match) return false
    const id = Number(match[1])
    if (req.method === 'PATCH') {
      sendJson(res, 200, { item: pantryService.updateItem(id, await readJsonBody(req)) })
      return true
    }
    if (req.method === 'DELETE') {
      pantryService.removeItem(id)
      res.writeHead(204)
      res.end()
      return true
    }
    return methodNotAllowed(res)
  }

  return { handle }
}
