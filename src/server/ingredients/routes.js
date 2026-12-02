import { httpError, readJsonBody, sendJson } from '../shared/http.js'
import { parseIngredientLine } from './parse.js'

const MAX_LINES = 200
const MAX_LINE_LENGTH = 300

function readLines(body) {
  const { lines } = body
  if (!Array.isArray(lines)) throw httpError('lines must be a list of text lines', 400)
  if (lines.length > MAX_LINES) throw httpError(`lines must have at most ${MAX_LINES} entries`, 400)
  for (const line of lines) {
    if (typeof line !== 'string') throw httpError('lines must contain only text', 400)
    if (line.length > MAX_LINE_LENGTH) throw httpError(`lines entries must be at most ${MAX_LINE_LENGTH} characters`, 400)
  }
  return lines
}

export function createIngredientRoutes() {
  async function handle(req, res, url) {
    if (url.pathname !== '/api/ingredients/parse') return false
    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'Method not allowed' })
      return true
    }
    const lines = readLines(await readJsonBody(req))
    sendJson(res, 200, { lines: lines.map(parseIngredientLine) })
    return true
  }

  return { handle }
}
