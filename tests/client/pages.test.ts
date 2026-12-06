import assert from 'node:assert/strict'
import test from 'node:test'

import { matchPage, type PageRoute } from '../../src/client/app/pages.js'

const route = (pattern: string): PageRoute => ({ pattern, render: () => undefined })
const routes = [route('/recipes/:slug'), route('/recipes'), route('/recipes/new'), route('/recipes/:slug/edit'), route('/recipes/add/import')]

test('literal paths win over parameters', () => {
  assert.equal(matchPage(routes, '/recipes/new')?.route.pattern, '/recipes/new')
  assert.equal(matchPage(routes, '/recipes/add/import')?.route.pattern, '/recipes/add/import')
  assert.equal(matchPage(routes, '/recipes')?.route.pattern, '/recipes')
})

test('parameters are captured and decoded', () => {
  const match = matchPage(routes, '/recipes/pad-thai/edit')
  assert.equal(match?.route.pattern, '/recipes/:slug/edit')
  assert.deepEqual(match?.params, { slug: 'pad-thai' })
  assert.deepEqual(matchPage(routes, '/recipes/caf%C3%A9/')?.params, { slug: 'café' })
})

test('unknown or malformed paths do not match', () => {
  assert.equal(matchPage(routes, '/plan'), null)
  assert.equal(matchPage(routes, '/recipes/a/b/c'), null)
  assert.equal(matchPage(routes, '/recipes/%E0%A4%A'), null)
  assert.equal(matchPage([], '/'), null)
})
