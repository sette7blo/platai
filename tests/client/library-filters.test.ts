import assert from 'node:assert/strict'
import test from 'node:test'

import { filtersToQuery, hasFilters, readFilters, readSort } from '../../src/client/recipes/library-filters.js'

test('the cooked sorts are read from and written to the URL', () => {
  assert.equal(readSort('recent'), 'recent')
  assert.equal(readSort('most'), 'most')
  assert.equal(readSort('cooked'), 'name')
  assert.equal(readSort(null), 'name')
  const filters = readFilters(new URLSearchParams('sort=most&favourite=1'))
  assert.equal(filters.sort, 'most')
  assert.equal(filtersToQuery(filters).toString(), 'favourite=1&sort=most')
  assert.equal(filtersToQuery({ ...filters, sort: 'name' }).toString(), 'favourite=1')
})

test('can make now round-trips through the URL and counts as a filter', () => {
  const filters = readFilters(new URLSearchParams('canMake=1'))
  assert.equal(filters.canMake, true)
  assert.equal(filtersToQuery(filters).toString(), 'canMake=1')
  assert.equal(hasFilters(filters), true)
  assert.equal(readFilters(new URLSearchParams('canMake=yes')).canMake, false)
})
