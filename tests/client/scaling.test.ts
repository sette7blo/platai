import assert from 'node:assert/strict'
import test from 'node:test'

import { scaleFactor, scaleLine, stepServings } from '../../src/client/recipes/scaling.js'

test('lines scale by servings, ranges too, and empty amounts stay empty', () => {
  const factor = scaleFactor(4, 6)
  assert.equal(factor, 1.5)
  assert.deepEqual(scaleLine({ quantity: 2, quantityMax: 3, food: 'garlic' }, factor), { quantity: 3, quantityMax: 4.5, food: 'garlic' })
  assert.deepEqual(scaleLine({ quantity: null, quantityMax: null }, factor), { quantity: null, quantityMax: null })
  const line = { quantity: 1, quantityMax: null }
  assert.equal(scaleLine(line, 1), line)
  assert.equal(scaleFactor(0, 4), 1)
  assert.equal(scaleFactor(4, 0), 1)
})

test('the stepper uses halves at small servings and whole numbers above', () => {
  assert.equal(stepServings(4, 1), 5)
  assert.equal(stepServings(4, -1), 3)
  assert.equal(stepServings(2, -1), 1.5)
  assert.equal(stepServings(1.5, 1), 2)
  assert.equal(stepServings(1, -1), 0.5)
  assert.equal(stepServings(0.5, -1), 0.5)
  assert.equal(stepServings(2.5, 1), 3)
  assert.equal(stepServings(2.5, -1), 2)
})

test('library filters round-trip through the URL with defaults left out', async () => {
  const { filtersToQuery, readFilters, formatMinutes, hasFilters } = await import('../../src/client/recipes/library-filters.js')
  const query = new URLSearchParams('q=soup&category=soup&favourite=1&maxMinutes=40&sort=newest&tag=winter&extra=1')
  const filters = readFilters(query)
  assert.equal(filtersToQuery(filters).toString(), 'q=soup&category=soup&tag=winter&favourite=1&maxMinutes=40&sort=newest')
  assert.equal(filtersToQuery(readFilters(new URLSearchParams())).toString(), '')
  assert.equal(readFilters(new URLSearchParams('maxMinutes=7&sort=rating')).maxMinutes, '')
  assert.equal(hasFilters(readFilters(new URLSearchParams('sort=newest'))), false)
  assert.equal(formatMinutes(45), '45 min')
  assert.equal(formatMinutes(90), '1 h 30 min')
  assert.equal(formatMinutes(120), '2 h')
})
