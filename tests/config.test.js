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
  assert.deepEqual(caps({}), { ai: false, aiVision: false })
  assert.deepEqual(caps({ AI_ENABLED: 'true' }), { ai: false, aiVision: false })
  const text = { AI_ENABLED: 'true', AI_BASE_URL: 'http://ai.local/v1', AI_TEXT_MODEL: 'm' }
  assert.deepEqual(caps(text), { ai: true, aiVision: false })
  assert.deepEqual(caps({ ...text, AI_VISION_MODEL: 'v' }), { ai: true, aiVision: true })
  assert.deepEqual(caps({ ...text, AI_ENABLED: 'false', AI_VISION_MODEL: 'v' }), { ai: false, aiVision: false })
})

test('capabilities never expose configuration values', () => {
  const caps = getCapabilities(loadConfig({
    AI_ENABLED: 'true', AI_BASE_URL: 'http://ai.local/v1', AI_TEXT_MODEL: 'm', AI_API_KEY: 'secret-key'
  }))
  assert.ok(!JSON.stringify(caps).includes('secret-key'))
  assert.deepEqual(Object.keys(caps), ['ai', 'aiVision'])
})
