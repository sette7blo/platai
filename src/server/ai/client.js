// The only code that calls the AI service: any OpenAI-compatible chat
// completions endpoint (instruction.md 14, configuration.md). The API key is
// sent as a Bearer token and never appears in an error or a log line.
import { httpError } from '../shared/http.js'

const TIMEOUT_MS = 120 * 1000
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
  const endpoint = `${String(baseUrl).replace(/\/+$/, '')}/chat/completions`

  async function chatJson({ model, messages }) {
    let response
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}) },
        body: JSON.stringify({ model, messages, response_format: { type: 'json_object' } }),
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
    let body
    try {
      body = await response.json()
    } catch {
      throw httpError('The AI answer could not be read', 502)
    }
    return parseAnswer(body?.choices?.[0]?.message?.content)
  }

  return { chatJson }
}
