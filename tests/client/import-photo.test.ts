import assert from 'node:assert/strict'
import test from 'node:test'

import { scaledSize } from '../../src/client/imports/photo.js'

test('a photo is scaled down to 2048 px on its long side, never up', () => {
  assert.deepEqual(scaledSize(4032, 3024), { width: 2048, height: 1536 })
  assert.deepEqual(scaledSize(3024, 4032), { width: 1536, height: 2048 })
  assert.deepEqual(scaledSize(800, 600), { width: 800, height: 600 })
})
