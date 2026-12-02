import assert from 'node:assert/strict'
import test from 'node:test'

import { PRIMARY_ROUTES, primaryRouteFor } from '../../src/client/app/routes.js'

test('the root and unknown paths open Today', () => {
  assert.equal(primaryRouteFor('/').path, '/today')
  assert.equal(primaryRouteFor('/nowhere').path, '/today')
})

test('nested paths belong to their primary destination', () => {
  assert.equal(primaryRouteFor('/recipes/pad-thai').path, '/recipes')
  assert.equal(primaryRouteFor('/plan/').path, '/plan')
  assert.equal(primaryRouteFor('/recipesbook').path, '/today')
})

test('every primary route maps to itself', () => {
  for (const route of PRIMARY_ROUTES) assert.equal(primaryRouteFor(route.path), route)
})
