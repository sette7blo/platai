import { httpError, readJsonBody, sendJson } from '../shared/http.js'
import { parseIngredientLine } from './parse.js'

const MAX_LINES = 200
const MAX_LINE_LENGTH = 300
const FOOD_PATH = /^\/api\/foods\/(\d+)$/
const MERGE_PATH = /^\/api\/foods\/(\d+)\/merge$/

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

function methodNotAllowed(res) {
  sendJson(res, 405, { error: 'Method not allowed' })
  return true
}

export function createIngredientRoutes(ingredientService) {
  async function handle(req, res, url) {
    if (url.pathname === '/api/ingredients/parse') {
      if (req.method !== 'POST') return methodNotAllowed(res)
      const lines = readLines(await readJsonBody(req))
      sendJson(res, 200, { lines: lines.map(parseIngredientLine) })
      return true
    }

    if (url.pathname === '/api/foods') {
      if (req.method !== 'GET') return methodNotAllowed(res)
      const foods = ingredientService.listFoods({
        q: url.searchParams.get('q') ?? undefined,
        category: url.searchParams.get('category') || undefined
      })
      sendJson(res, 200, { foods })
      return true
    }

    const merge = MERGE_PATH.exec(url.pathname)
    if (merge) {
      if (req.method !== 'POST') return methodNotAllowed(res)
      const food = ingredientService.mergeFood(Number(merge[1]), await readJsonBody(req))
      sendJson(res, 200, { food })
      return true
    }

    const match = FOOD_PATH.exec(url.pathname)
    if (match) {
      if (req.method !== 'PATCH') return methodNotAllowed(res)
      const food = ingredientService.updateFood(Number(match[1]), await readJsonBody(req))
      sendJson(res, 200, { food })
      return true
    }

    return false
  }

  return { handle }
}
