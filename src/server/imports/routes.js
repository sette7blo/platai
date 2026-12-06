import { readJsonBody, readRequestBuffer, sendJson } from '../shared/http.js'

const MAX_JSON_IMPORT_BYTES = 5 * 1024 * 1024
const MAX_PHOTO_BYTES = 10 * 1024 * 1024

function methodNotAllowed(res) {
  sendJson(res, 405, { error: 'Method not allowed' })
  return true
}

// A link, text or photo answers with a draft to finish in the editor
// (`{ import }`); JSON adds its recipes (`{ recipes, skipped }`).
export function createImportRoutes(importService) {
  const sources = {
    '/api/imports/url': async (req) => importService.importUrl((await readJsonBody(req)).url),
    '/api/imports/text': async (req) => importService.importText((await readJsonBody(req)).text),
    '/api/imports/photo': async (req) => importService.importPhoto(
      await readRequestBuffer(req, { maxBytes: MAX_PHOTO_BYTES, tooLargeMessage: 'The photo must be 10 MB or smaller' }))
  }

  async function handle(req, res, url) {
    if (url.pathname === '/api/imports/json') {
      if (req.method !== 'POST') return methodNotAllowed(res)
      const body = await readJsonBody(req, { maxBytes: MAX_JSON_IMPORT_BYTES, tooLargeMessage: 'JSON import must be 5 MB or smaller' })
      sendJson(res, 201, importService.importJson(body.json))
      return true
    }

    const source = sources[url.pathname]
    if (!source) return false
    if (req.method !== 'POST') return methodNotAllowed(res)
    sendJson(res, 200, { import: await source(req) })
    return true
  }

  return { handle }
}
