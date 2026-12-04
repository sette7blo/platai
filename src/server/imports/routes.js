import { readJsonBody, readRequestBuffer, sendJson } from '../shared/http.js'

const ITEM_PATH = /^\/api\/inbox\/(\d+)$/
const APPROVE_PATH = /^\/api\/inbox\/(\d+)\/approve$/
const MAX_JSON_IMPORT_BYTES = 5 * 1024 * 1024
const MAX_PHOTO_BYTES = 10 * 1024 * 1024

function methodNotAllowed(res) {
  sendJson(res, 405, { error: 'Method not allowed' })
  return true
}

export function createImportRoutes(importService) {
  async function handleItem(req, res, id) {
    if (req.method === 'GET') {
      sendJson(res, 200, { item: importService.getItem(id) })
      return true
    }
    if (req.method === 'PATCH') {
      sendJson(res, 200, { item: importService.updateItem(id, await readJsonBody(req)) })
      return true
    }
    if (req.method === 'DELETE') {
      importService.discardItem(id)
      res.writeHead(204)
      res.end()
      return true
    }
    return methodNotAllowed(res)
  }

  async function handle(req, res, url) {
    if (url.pathname === '/api/inbox') {
      if (req.method !== 'GET') return methodNotAllowed(res)
      sendJson(res, 200, { items: importService.listItems({ status: url.searchParams.get('status') || undefined }) })
      return true
    }

    if (url.pathname === '/api/imports/json') {
      if (req.method !== 'POST') return methodNotAllowed(res)
      const body = await readJsonBody(req, { maxBytes: MAX_JSON_IMPORT_BYTES, tooLargeMessage: 'JSON import must be 5 MB or smaller' })
      sendJson(res, 201, { items: importService.importJson(body.json) })
      return true
    }

    if (url.pathname === '/api/imports/url') {
      if (req.method !== 'POST') return methodNotAllowed(res)
      const body = await readJsonBody(req)
      sendJson(res, 201, { items: [await importService.importUrl(body.url)] })
      return true
    }

    if (url.pathname === '/api/imports/text') {
      if (req.method !== 'POST') return methodNotAllowed(res)
      const body = await readJsonBody(req)
      sendJson(res, 201, { items: [await importService.importText(body.text)] })
      return true
    }

    if (url.pathname === '/api/imports/photo') {
      if (req.method !== 'POST') return methodNotAllowed(res)
      const buffer = await readRequestBuffer(req, { maxBytes: MAX_PHOTO_BYTES, tooLargeMessage: 'The photo must be 10 MB or smaller' })
      sendJson(res, 201, { items: [await importService.importPhoto(buffer)] })
      return true
    }

    const approve = APPROVE_PATH.exec(url.pathname)
    if (approve) {
      if (req.method !== 'POST') return methodNotAllowed(res)
      sendJson(res, 201, { recipe: importService.approveItem(Number(approve[1])) })
      return true
    }

    const item = ITEM_PATH.exec(url.pathname)
    if (item) return handleItem(req, res, Number(item[1]))

    return false
  }

  return { handle }
}
