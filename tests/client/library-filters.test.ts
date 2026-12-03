import assert from 'node:assert/strict'
import test from 'node:test'

import { filtersToQuery, readFilters, readSort } from '../../src/client/recipes/library-filters.js'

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
