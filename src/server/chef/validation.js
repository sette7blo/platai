import { httpError } from '../shared/http.js'

const MAX_MESSAGES = 40
const MAX_MESSAGE = 4000
const MAX_TOTAL = 24000
const MAX_RECIPE_BYTES = 64 * 1024
export const PANTRY_RULES = ['only', 'mostly', 'any']

export function readBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw httpError('Body must be an object', 400)
  return body
}

export function readText(value, name, max, { required = false } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) throw httpError(`${name} is required`, 400)
    return ''
  }
  if (typeof value !== 'string') throw httpError(`${name} must be text`, 400)
  const text = value.replace(/\s+/g, ' ').trim()
  if (required && !text) throw httpError(`${name} is required`, 400)
  if (text.length > max) throw httpError(`${name} can be at most ${max} characters`, 400)
  return text
}

export function readFlag(value, name, fallback) {
  if (value === undefined) return fallback
  if (typeof value !== 'boolean') throw httpError(`${name} must be true or false`, 400)
  return value
}

export function readWholeNumber(value, name, min, max) {
  if (value === undefined || value === null) return null
  if (!Number.isInteger(value) || value < min || value > max) throw httpError(`${name} must be a whole number from ${min} to ${max}`, 400)
  return value
}

export function readMessages(value) {
  if (!Array.isArray(value) || !value.length || value.length > MAX_MESSAGES) {
    throw httpError(`messages must be a list of 1 to ${MAX_MESSAGES} messages`, 400)
  }
  const messages = value.map((message) => {
    if (!message || typeof message !== 'object' || !['user', 'assistant'].includes(message.role) || typeof message.content !== 'string') {
      throw httpError('Each message needs a role (user or assistant) and content', 400)
    }
    const content = message.content.trim()
    if (!content) throw httpError('A message cannot be empty', 400)
    if (content.length > MAX_MESSAGE) throw httpError(`A message can be at most ${MAX_MESSAGE} characters`, 400)
    return { role: message.role, content }
  })
  if (messages.at(-1).role !== 'user') throw httpError('The last message must be from the user', 400)
  // The oldest turns go first when the conversation grows too long.
  let total = messages.reduce((sum, message) => sum + message.content.length, 0)
  while (total > MAX_TOTAL && messages.length > 1) total -= messages.shift().content.length
  if (messages[0].role !== 'user') messages.shift()
  return messages
}

// A recipe Chef answered with, sent back by the client: a library slug, or
// a schema.org object with a name and ingredients.
export function readRecipe(value) {
  if (typeof value === 'string' && value.trim()) return { slug: value.trim() }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw httpError('recipe must be a recipe slug or a schema.org Recipe', 400)
  if (Buffer.byteLength(JSON.stringify(value)) > MAX_RECIPE_BYTES) throw httpError('recipe is too large', 400)
  if (typeof value.name !== 'string' || !value.name.trim()) throw httpError('recipe needs a name', 400)
  if (!Array.isArray(value.recipeIngredient) || !value.recipeIngredient.length || !value.recipeIngredient.every((line) => typeof line === 'string')) {
    throw httpError('recipe needs recipeIngredient as a list of text', 400)
  }
  return { object: { ...value, '@type': 'Recipe' } }
}
