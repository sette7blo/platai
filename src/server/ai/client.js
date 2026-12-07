// The only code that calls the AI service: any OpenAI-compatible
// chat completions and image generation endpoint (instruction.md 14,
// configuration.md). The API key is sent as a Bearer token and never appears
// in an error or a log line.
import { httpError } from '../shared/http.js'

// Reasoning models planning a week or writing a recipe can think for minutes.
export const TIMEOUT_MS = 300 * 1000
const MAX_DETAIL = 200

// Removes the key, and anything shaped like one, from a provider message.
function redact(text, apiKey) {
  let out = String(text ?? '')
  if (apiKey) out = out.split(apiKey).join('[key]')
  return out.replace(/\b(?:sk|xai)-[A-Za-z0-9_*.-]{6,}/g, '[key]').slice(0, MAX_DETAIL)
}

async function providerMessage(response, apiKey) {
  try {
    const body = await response.json()
    return redact(body?.error?.message ?? body?.error ?? body?.message ?? '', apiKey)
  } catch {
    return ''
  }
}

// The answer as an object: models sometimes wrap JSON in a code fence.
function parseAnswer(content) {
  const text = String(content ?? '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  try {
    const value = JSON.parse(text)
    if (value && typeof value === 'object' && !Array.isArray(value)) return value
  } catch {
    // Reported below.
  }
  throw httpError('The AI answer could not be read', 502)
}

export function createAiClient({ baseUrl, apiKey = '', fetch = globalThis.fetch, timeoutMs = TIMEOUT_MS }) {
  const base = String(baseUrl).replace(/\/+$/, '')

  // One POST to the service; answers the parsed JSON body or throws a 502
  // (504 on a timeout) that never contains the key.
  async function post(pathname, payload) {
    let response
    try {
      response = await fetch(`${base}${pathname}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}) },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(timeoutMs)
      })
    } catch (error) {
      if (error?.name === 'TimeoutError') throw httpError('The AI service did not answer in time', 504)
      throw httpError('The AI service could not be reached', 502)
    }
    // Some services answer 403 with a message when they decline a request;
    // a bare 401 or 403 is a key problem.
    if (response.status === 401 || response.status === 403) {
      const detail = response.status === 403 ? await providerMessage(response, apiKey) : ''
      if (detail) throw httpError(`The AI service declined the request: ${detail}`, 502)
      throw httpError('The AI service refused the API key; check AI_API_KEY', 502)
    }
    if (!response.ok) {
      const detail = await providerMessage(response, apiKey)
      throw httpError(`The AI service answered ${response.status}${detail ? `: ${detail}` : ''}`, 502)
    }
    try {
      return await response.json()
    } catch {
      throw httpError('The AI answer could not be read', 502)
    }
  }

  // reasoningEffort: how long a reasoning model thinks; left out, the
  // provider's default.
  async function chatJson({ model, messages, reasoningEffort = null }) {
    const body = await post('/chat/completions', { model, messages, response_format: { type: 'json_object' }, ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}) })
    return parseAnswer(body?.choices?.[0]?.message?.content)
  }

  // One picture, as bytes: `{ data, mediaType }`.
  async function generateImage({ model, prompt }) {
    const body = await post('/images/generations', { model, prompt, n: 1, response_format: 'b64_json' })
    const encoded = body?.data?.[0]?.b64_json
    if (typeof encoded !== 'string' || !encoded) throw httpError('The AI service sent no picture', 502)
    return { data: Buffer.from(encoded, 'base64') }
  }

  return { chatJson, generateImage }
}
