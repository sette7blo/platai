import assert from 'node:assert/strict'
import test from 'node:test'

import { nextTucked, TOP_ZONE } from '../../src/client/chef/fab-scroll.js'

test('scrolling down past the top tucks the chef button', () => {
  assert.equal(nextTucked(false, 300, 340), true)
})

test('scrolling up brings it back', () => {
  assert.equal(nextTucked(true, 900, 860), false)
})

test('near the top of the page it always shows', () => {
  assert.equal(nextTucked(true, TOP_ZONE - 40, TOP_ZONE), false)
  assert.equal(nextTucked(true, 0, 60), false)
})

test('small moves keep the current state', () => {
  assert.equal(nextTucked(true, 500, 497), true)
  assert.equal(nextTucked(false, 500, 505), false)
})
