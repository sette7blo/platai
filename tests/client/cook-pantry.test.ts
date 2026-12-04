import assert from 'node:assert/strict'
import test from 'node:test'

import { askUsePantry, pantryText } from '../../src/client/shared/cook-pantry.js'

test('the setting answers, and "ask" asks', () => {
  const never = (): boolean => { throw new Error('asked') }
  assert.equal(askUsePantry('always', never), true)
  assert.equal(askUsePantry('never', never), false)
  assert.equal(askUsePantry('ask', () => true), true)
  assert.equal(askUsePantry('ask', () => false), false)
})

test('the pantry result reads as one line', () => {
  assert.equal(pantryText(null), '')
  assert.equal(pantryText({ used: [] }), 'Nothing to take from the pantry.')
  assert.equal(pantryText({ used: [], error: 'The pantry could not be updated.' }), 'The pantry could not be updated.')
  assert.equal(pantryText({ used: [
    { food: 'flour', used: { quantity: 0.2, unit: 'kg' }, left: { quantity: 0.8, unit: 'kg' } },
    { food: 'egg', used: { quantity: 2, unit: null }, left: null }
  ] }), 'Taken from the pantry: flour 0.2 kg, egg 2 (used up).')
})
