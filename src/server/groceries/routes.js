import { readJsonBody, sendJson } from '../shared/http.js'

const LINE_PATH = /^\/api\/groceries\/(\d+)$/
const NEED_PATH = /^\/api\/groceries\/(\d+)\/need$/

function methodNotAllowed(res) {
  sendJson(res, 405, { error: 'Method not allowed' })
  return true
}

export function createGroceryRoutes(groceryService) {
  async function handle(req, res, url) {
    if (url.pathname === '/api/groceries') {
      if (req.method === 'GET') {
        sendJson(res, 200, groceryService.listLines())
        return true
      }
      if (req.method === 'POST') {
        sendJson(res, 201, { line: groceryService.addLine(await readJsonBody(req)) })
        return true
      }
      return methodNotAllowed(res)
    }

    if (url.pathname === '/api/groceries/generate') {
      if (req.method !== 'POST') return methodNotAllowed(res)
      sendJson(res, 200, groceryService.generate(await readJsonBody(req)))
      return true
    }

    if (url.pathname === '/api/groceries/clear-checked') {
      if (req.method !== 'POST') return methodNotAllowed(res)
      sendJson(res, 200, groceryService.clearChecked())
      return true
    }

    if (url.pathname === '/api/groceries/clear') {
      if (req.method !== 'POST') return methodNotAllowed(res)
      sendJson(res, 200, groceryService.clearAll())
      return true
    }

    if (url.pathname === '/api/groceries/confirm-pantry') {
      if (req.method !== 'POST') return methodNotAllowed(res)
      sendJson(res, 200, groceryService.confirmPantry())
      return true
    }

    const need = NEED_PATH.exec(url.pathname)
    if (need) {
      if (req.method !== 'POST') return methodNotAllowed(res)
      sendJson(res, 200, groceryService.needLine(Number(need[1])))
      return true
    }

    if (url.pathname === '/api/groceries/export.txt') {
      if (req.method !== 'GET') return methodNotAllowed(res)
      const body = groceryService.exportText()
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
      res.end(body)
      return true
    }

    const match = LINE_PATH.exec(url.pathname)
    if (!match) return false
    const id = Number(match[1])
    if (req.method === 'PATCH') {
      sendJson(res, 200, { line: groceryService.updateLine(id, await readJsonBody(req)) })
      return true
    }
    if (req.method === 'DELETE') {
      groceryService.removeLine(id)
      res.writeHead(204)
      res.end()
      return true
    }
    return methodNotAllowed(res)
  }

  return { handle }
}
