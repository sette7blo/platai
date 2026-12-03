import assert from 'node:assert/strict'
import test from 'node:test'

import { matchPage, type PageRoute } from '../../src/client/app/pages.js'
import { cookHref, readServings } from '../../src/client/recipes/cook-query.js'
import { scaleFactor, scaleLine } from '../../src/client/recipes/scaling.js'

test('servings come from the URL when sensible, and scale the ingredients', () => {
  assert.equal(readServings('6', 4), 6)
  assert.equal(readServings('1.5', 4), 1.5)
  assert.equal(readServings(null, 4), 4)
  assert.equal(readServings('0', 4), 4)
  assert.equal(readServings('lots', 4), 4)
  const line = scaleLine({ quantity: 200, quantityMax: null }, scaleFactor(4, readServings('6', 4)))
  assert.equal(line.quantity, 300)
})

test('the cook address opens the recipe page in cook mode with its servings', () => {
  assert.equal(cookHref('soup', 6), '/recipes/soup?cook=1&servings=6')
  assert.equal(cookHref('soup', 1 / 3), '/recipes/soup?cook=1&servings=0.33')
  assert.equal(cookHref('soup'), '/recipes/soup?cook=1')
  assert.equal(cookHref('pho bo', null), '/recipes/pho%20bo?cook=1')
})

test('the old cook route still matches before the recipe page', () => {
  const render = (): void => undefined
  const routes: PageRoute[] = [
    { pattern: '/recipes/:slug', render },
    { pattern: '/recipes/:slug/cook', render }
  ]
  assert.equal(matchPage(routes, '/recipes/soup/cook')?.route.pattern, '/recipes/:slug/cook')
  assert.deepEqual(matchPage(routes, '/recipes/soup/cook')?.params, { slug: 'soup' })
})
