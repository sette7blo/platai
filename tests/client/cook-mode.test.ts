import assert from 'node:assert/strict'
import test from 'node:test'

import { matchPage, type PageRoute } from '../../src/client/app/pages.js'
import { cookSteps, readServings, readStep, stepQuery, swipeDirection } from '../../src/client/recipes/cook-steps.js'
import { scaleFactor, scaleLine } from '../../src/client/recipes/scaling.js'

test('steps are numbered in order and keep their group', () => {
  const steps = cookSteps([{ group: null, text: 'Chop.' }, { group: 'Sauce', text: 'Stir.' }])
  assert.deepEqual(steps.map((step) => [step.number, step.group, step.text]), [[1, null, 'Chop.'], [2, 'Sauce', 'Stir.']])
})

test('the step from the URL stays within the recipe', () => {
  assert.equal(readStep(null, 5), 1)
  assert.equal(readStep('3', 5), 3)
  assert.equal(readStep('9', 5), 5)
  assert.equal(readStep('0', 5), 1)
  assert.equal(readStep('-2', 5), 1)
  assert.equal(readStep('two', 5), 1)
  assert.equal(readStep('3', 0), 1)
})

test('the step is written to the URL and other parameters are kept', () => {
  assert.equal(stepQuery(new URLSearchParams('servings=6'), 3), '?servings=6&step=3')
  assert.equal(stepQuery(new URLSearchParams('servings=6&step=3'), 1), '?servings=6')
  assert.equal(stepQuery(new URLSearchParams(''), 1), '')
})

test('servings come from the URL when sensible, and scale the ingredients panel', () => {
  assert.equal(readServings('6', 4), 6)
  assert.equal(readServings('1.5', 4), 1.5)
  assert.equal(readServings(null, 4), 4)
  assert.equal(readServings('0', 4), 4)
  assert.equal(readServings('lots', 4), 4)
  const line = scaleLine({ quantity: 200, quantityMax: null }, scaleFactor(4, readServings('6', 4)))
  assert.equal(line.quantity, 300)
})

test('only a clear sideways swipe changes step', () => {
  assert.equal(swipeDirection(-80, 10), 1)
  assert.equal(swipeDirection(80, -10), -1)
  assert.equal(swipeDirection(-30, 0), 0)
  assert.equal(swipeDirection(-80, 70), 0)
})

test('the cook route wins over the recipe page', () => {
  const render = (): void => undefined
  const routes: PageRoute[] = [
    { pattern: '/recipes/:slug', render },
    { pattern: '/recipes/:slug/cook', render }
  ]
  assert.equal(matchPage(routes, '/recipes/soup/cook')?.route.pattern, '/recipes/:slug/cook')
  assert.deepEqual(matchPage(routes, '/recipes/soup/cook')?.params, { slug: 'soup' })
})
