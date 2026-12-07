import assert from 'node:assert/strict'
import test from 'node:test'

import { loadConfig } from '../src/server/config/config.js'
import { getCapabilities } from '../src/server/config/capabilities.js'

test('defaults: port 3192, data in ./data, AI off', () => {
  const config = loadConfig({})
  assert.equal(config.server.port, 3192)
  assert.equal(config.server.dbPath, './data/platai.db')
  assert.equal(config.ai.enabled, false)
})

test('an invalid port is refused at startup', () => {
  assert.throws(() => loadConfig({ PLATAI_PORT: '70000' }), /PLATAI_PORT/)
  assert.throws(() => loadConfig({ PLATAI_PORT: 'abc' }), /PLATAI_PORT/)
})

test('capabilities report AI only when it is enabled and configured', () => {
  const caps = (env) => getCapabilities(loadConfig(env))
  assert.deepEqual(caps({}), { ai: false, aiVision: false, aiImage: false })
  assert.deepEqual(caps({ AI_ENABLED: 'true' }), { ai: false, aiVision: false, aiImage: false })
  const text = { AI_ENABLED: 'true', AI_BASE_URL: 'http://ai.local/v1', AI_TEXT_MODEL: 'm' }
  assert.deepEqual(caps(text), { ai: true, aiVision: false, aiImage: false })
  assert.deepEqual(caps({ ...text, AI_VISION_MODEL: 'v' }), { ai: true, aiVision: true, aiImage: false })
  assert.deepEqual(caps({ ...text, AI_IMAGE_MODEL: 'i' }), { ai: true, aiVision: false, aiImage: true })
  assert.deepEqual(caps({ ...text, AI_ENABLED: 'false', AI_VISION_MODEL: 'v' }), { ai: false, aiVision: false, aiImage: false })
})

test('capabilities never expose configuration values', () => {
  const caps = getCapabilities(loadConfig({
    AI_ENABLED: 'true', AI_BASE_URL: 'http://ai.local/v1', AI_TEXT_MODEL: 'm', AI_API_KEY: 'secret-key'
  }))
  assert.ok(!JSON.stringify(caps).includes('secret-key'))
  assert.deepEqual(Object.keys(caps), ['ai', 'aiVision', 'aiImage'])
})

test('AI reasoning effort and timeout are read, and anything else means the default', () => {
  assert.equal(loadConfig({}).ai.reasoningEffort, null)
  assert.equal(loadConfig({}).ai.timeoutSeconds, null)
  for (const [value, effort] of [[' Low ', 'low'], ['medium', 'medium'], ['high', 'high'], ['max', null], ['', null]]) {
    assert.equal(loadConfig({ AI_REASONING_EFFORT: value }).ai.reasoningEffort, effort)
  }
  assert.equal(loadConfig({ AI_TIMEOUT_SECONDS: ' 600 ' }).ai.timeoutSeconds, 600)
  for (const bad of ['', '0', '-5', '1.5', 'soon']) assert.equal(loadConfig({ AI_TIMEOUT_SECONDS: bad }).ai.timeoutSeconds, null)
})
