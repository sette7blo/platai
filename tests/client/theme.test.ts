import assert from 'node:assert/strict'
import test from 'node:test'

import { parsePreference, resolveTheme } from '../../src/client/app/theme.js'

test('a stored theme choice falls back to following the device', () => {
  assert.equal(parsePreference('dark'), 'dark')
  assert.equal(parsePreference('light'), 'light')
  assert.equal(parsePreference(null), 'system')
  assert.equal(parsePreference('sepia'), 'system')
})

test('an explicit theme wins over the device setting', () => {
  assert.equal(resolveTheme('light', true), 'light')
  assert.equal(resolveTheme('dark', false), 'dark')
  assert.equal(resolveTheme('system', true), 'dark')
  assert.equal(resolveTheme('system', false), 'light')
})
