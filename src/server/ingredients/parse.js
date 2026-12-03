// Text ingredient line -> structured line. Pure and deterministic: no
// database, no AI. instruction.md 6.1 and 6.2.
import { matchUnitAt } from './units.js'

const UNICODE_FRACTIONS = {
  '½': '1/2', '⅓': '1/3', '⅔': '2/3', '¼': '1/4', '¾': '3/4',
  '⅕': '1/5', '⅖': '2/5', '⅗': '3/5', '⅘': '4/5', '⅙': '1/6',
  '⅚': '5/6', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8'
}

// One amount: mixed number, fraction, or integer/decimal ("0,5" too).
const NUMBER = String.raw`(?:\d+\s+\d+\s*/\s*\d+|\d+\s*/\s*\d+|\d+(?:[.,]\d+)?)`
const QUANTITY = new RegExp(String.raw`^(${NUMBER})(?:\s*(?:-|–|—|to|or)\s*(${NUMBER}))?(?![\d/])`, 'i')

const LEADING_NOISE = /^(?:[-*•·▢□☐✓]+\s*|\d+[.)]\s+(?=\D))/u
const APPROXIMATE = /^(?:about|approx\.?|approximately|around|roughly|~)\s*/i
const OPTIONAL = /\(\s*optional\s*\)|,?\s*\boptional\b\s*:?/i
const TO_TASTE = /,?\s*\b(?:to taste|as needed)\b\s*/i
const ARTICLE = /^(?:a|an|one)\s+/i
const VAGUE = /^(?:little|few|bit|splash|drizzle|glug|couple|good|generous|small amount)\b/i
// A vague amount before the food: no quantity, kept as a note ("a few").
const VAGUE_AMOUNT = /^(?:(?:a|an)\s+(?:little(?:\s+bit)?|few|bit|couple|splash|drizzle|glug|dollop|knob|sprinkle|small amount)|some|several)(?:\s+of)?\s+(?=\S)/i
const UNNOTED = /^(?:some|several)\b/i
// "a good pinch of salt" is a pinch of salt.
const UNIT_ADJECTIVE = /^((?:a|an)\s+)(?:good|generous|big|large|small|heaping|heaped|level)\s+/i

function emptyLine(original) {
  return { quantity: null, quantityMax: null, unit: null, food: null, note: null, optional: false, original }
}

function clean(text) {
  return text.replace(/\s+/g, ' ').replace(/^[\s,;:.-]+|[\s,;:]+$/g, '').trim()
}

function normalizeText(text) {
  // "1½" -> "1 1/2"; the fraction slash ("1⁄2") is read as a plain slash.
  const result = text.replace(/(\d?)([½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])/g, (_, digit, glyph) => `${digit ? `${digit} ` : ''}${UNICODE_FRACTIONS[glyph]}`)
  return result.replace(/⁄/g, '/').replace(/\s+/g, ' ').trim()
}

function toNumber(text) {
  const value = text.replace(/\s+/g, ' ').trim()
  const mixed = /^(\d+) (\d+)\s*\/\s*(\d+)$/.exec(value)
  if (mixed) return Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3])
  const fraction = /^(\d+)\s*\/\s*(\d+)$/.exec(value)
  if (fraction) return Number(fraction[2]) ? Number(fraction[1]) / Number(fraction[2]) : NaN
  // "1,000" is a thousands separator; "0,5" is a decimal comma.
  if (/^[1-9]\d{0,2},\d{3}$/.test(value)) return Number(value.replace(',', ''))
  return Number(value.replace(',', '.'))
}

function round(value) {
  return Math.round(value * 1e6) / 1e6
}

// Pulls "(14 oz)" style groups out of the line; they become notes.
function extractParentheses(text) {
  const notes = []
  const rest = text.replace(/\(([^()]*)\)/g, (_, inner) => {
    const note = clean(inner)
    if (note) notes.push(note)
    return ' '
  })
  return { rest: rest.replace(/\s+/g, ' ').trim(), notes }
}

function readQuantity(text) {
  const match = QUANTITY.exec(text)
  if (!match) return null
  const quantity = toNumber(match[1])
  const quantityMax = match[2] ? toNumber(match[2]) : null
  if (!Number.isFinite(quantity) || (quantityMax !== null && !Number.isFinite(quantityMax))) return null
  return {
    quantity: round(quantity),
    quantityMax: quantityMax !== null && quantityMax > quantity ? round(quantityMax) : null,
    rest: text.slice(match[0].length).trim()
  }
}

// A unit without an amount only counts before "of" ("pinch of salt") or for
// units that never take one ("pinch salt"), so "can opener" stays a food.
function readUnit(text, hasQuantity) {
  const match = matchUnitAt(text)
  if (!match) return null
  const rest = text.slice(match.length).trim()
  if (!hasQuantity && match.unit.dimension !== 'none' && !/^of\b/i.test(rest)) return null
  return { unit: match.unit.key, rest: rest.replace(/^of\s+/i, '') }
}

function interpret(text, original) {
  const line = emptyLine(original)
  let rest = normalizeText(text).replace(LEADING_NOISE, '')

  if (/:\s*$/.test(rest) && !/^\d/.test(rest)) {
    line.note = clean(rest) || null
    return line
  }

  if (OPTIONAL.test(rest)) {
    line.optional = true
    rest = rest.replace(OPTIONAL, ' ').trim()
  }

  const parens = extractParentheses(rest)
  rest = parens.rest.replace(APPROXIMATE, '')

  const amount = readQuantity(rest)
  if (amount) {
    line.quantity = amount.quantity
    line.quantityMax = amount.quantityMax
    rest = amount.rest
  }

  const notes = []
  if (!amount) {
    const vague = VAGUE_AMOUNT.exec(rest)
    if (vague) {
      // A vague number of a unit ("a few sprigs of thyme") is some thyme.
      rest = rest.slice(vague[0].length)
      const unit = matchUnitAt(rest)
      const unitText = unit ? rest.slice(0, unit.length) : ''
      if (unit) rest = rest.slice(unit.length).replace(/^\s*of\s+/i, '').trim()
      const note = clean(`${vague[0].replace(/\s+of\s*$/i, '')} ${unitText}`)
      if (unit || !UNNOTED.test(vague[0])) notes.push(note)
    } else {
      const adjective = UNIT_ADJECTIVE.exec(rest)
      if (adjective && matchUnitAt(rest.slice(adjective[0].length))) rest = adjective[1] + rest.slice(adjective[0].length)
    }
  }

  // "a pinch of salt", "an onion": the article is an amount of one, except
  // in vague amounts ("a little olive oil"), which keep their text.
  if (!amount && ARTICLE.test(rest)) {
    const withoutArticle = rest.replace(ARTICLE, '')
    if (withoutArticle && !VAGUE.test(withoutArticle)) {
      line.quantity = 1
      rest = withoutArticle
    }
  }

  const unit = readUnit(rest, line.quantity !== null)
  if (unit) {
    line.unit = unit.unit
    rest = unit.rest
  }

  // Everything after the first comma is preparation ("flour, sifted").
  const comma = rest.indexOf(',')
  if (comma !== -1) {
    notes.push(clean(rest.slice(comma + 1)))
    rest = rest.slice(0, comma)
  }

  if (TO_TASTE.test(rest)) {
    rest = rest.replace(TO_TASTE, ' ')
    if (!line.unit && line.quantity === null) line.unit = 'to-taste'
    else notes.push('to taste')
  }
  for (let i = 0; i < notes.length; i++) {
    if (!line.unit && line.quantity === null && /^(?:or )?(?:to taste|as needed)$/i.test(notes[i])) {
      line.unit = 'to-taste'
      notes.splice(i--, 1)
    }
  }

  line.food = clean(rest.replace(/^of\s+/i, '')) || null
  const note = [...parens.notes, ...notes].filter(Boolean).join(', ')
  line.note = note || null
  return line
}

// Never throws: anything it cannot read stays in `food`, and `original`
// always keeps the text as given.
export function parseIngredientLine(text) {
  const original = typeof text === 'string' ? text : String(text ?? '')
  try {
    return interpret(original, original)
  } catch {
    const line = emptyLine(original)
    line.food = clean(original) || null
    return line
  }
}
