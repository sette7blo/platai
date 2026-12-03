// schema.org Recipe nodes from HTML pages and JSON documents. No HTML parser:
// JSON-LD lives in <script type="application/ld+json"> blocks.

const SCRIPT = /<script\b[^>]*\btype\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script\s*>/gi
const MAX_DEPTH = 12

function parseBlock(text) {
  const cleaned = text
    .replace(/^\s*<!--/, '').replace(/-->\s*$/, '')
    .replace(/^\s*\/\/\s*<!\[CDATA\[/, '').replace(/\/\/\s*\]\]>\s*$/, '')
    .replace(/^\s*<!\[CDATA\[/, '').replace(/\]\]>\s*$/, '')
    .trim()
  try {
    return JSON.parse(cleaned)
  } catch {
    // Some sites leave raw newlines inside strings, which JSON forbids.
    try {
      return JSON.parse(cleaned.replace(/[\r\n\t]+/g, ' '))
    } catch {
      return null
    }
  }
}

export function extractJsonLd(html) {
  const blocks = []
  for (const match of String(html).matchAll(SCRIPT)) {
    const data = parseBlock(match[1])
    if (data !== null) blocks.push(data)
  }
  return blocks
}

function isRecipe(node) {
  const type = node['@type']
  const types = Array.isArray(type) ? type : [type]
  return types.some((value) => typeof value === 'string' && /^(?:https?:\/\/schema\.org\/)?Recipe$/i.test(value))
}

// Every Recipe node in a document: top level, lists, @graph and nested
// objects (mainEntity, itemListElement), without visiting a node twice.
export function findRecipes(data) {
  const found = []
  const seen = new Set()
  function visit(node, depth) {
    if (!node || typeof node !== 'object' || depth > MAX_DEPTH || seen.has(node)) return
    seen.add(node)
    if (Array.isArray(node)) {
      for (const item of node) visit(item, depth + 1)
      return
    }
    if (isRecipe(node)) {
      found.push(node)
      return
    }
    for (const value of Object.values(node)) visit(value, depth + 1)
  }
  visit(data, 0)
  return found
}
