import assert from 'node:assert/strict'
import test from 'node:test'

import { displayUnit, formatAmount, formatFraction } from '../../src/client/recipes/quantity-format.js'

test('fractions are friendly', () => {
  assert.equal(formatFraction(1 / 3), '1/3')
  assert.equal(formatFraction(1.5), '1 1/2')
  assert.equal(formatFraction(0.125), '1/8')
  assert.equal(formatFraction(2.98), '3')
  assert.equal(formatFraction(0.02), '0.02')
})

test('amounts match the server display rules', () => {
  assert.equal(formatAmount(1 / 3, null, 'cup', 'us'), '1/3 cup')
  assert.equal(formatAmount(1.5, null, 'tsp', 'us'), '1 1/2 tsp')
  assert.equal(formatAmount(2, null, 'cup', 'us'), '2 cups')
  assert.equal(formatAmount(250, null, 'g', 'metric'), '250 g')
  assert.equal(formatAmount(1500, null, 'g', 'metric'), '1.5 kg')
  assert.equal(formatAmount(3.333, null, 'g', 'metric'), '3.3 g')
  assert.equal(formatAmount(2, null, 'clove', 'metric'), '2 cloves')
  assert.equal(formatAmount(null, null, 'to-taste', 'us'), 'to taste')
  assert.equal(formatAmount(3, null, null, 'metric'), '3')
  assert.equal(formatAmount(2, null, 'handful of', 'us'), '2 handful of')
})

test('amounts convert to the profile unit system', () => {
  assert.equal(formatAmount(16, null, 'oz', 'metric'), '454 g')
  assert.equal(formatAmount(1, null, 'cup', 'metric'), '237 ml')
  assert.equal(formatAmount(15, null, 'ml', 'us'), '1 tbsp')
  assert.equal(formatAmount(3, null, 'tsp', 'us'), '1 tbsp')
  assert.equal(formatAmount(2, null, 'pint', 'us'), '2 pints')
})

test('as written shows each amount in the unit it was written in', () => {
  assert.equal(formatAmount(24, null, 'oz', 'original'), '24 oz')
  assert.equal(formatAmount(1, null, 'tsp', 'original'), '1 tsp')
  assert.equal(formatAmount(3, null, 'cup', 'original'), '3 cups')
  assert.equal(formatAmount(3, null, 'tsp', 'original'), '3 tsp')
  assert.equal(formatAmount(0.5, null, 'kg', 'original'), '0.5 kg')
  assert.equal(formatAmount(2, 3, 'tbsp', 'original'), '2-3 tbsp')
})

test('ranges keep one unit for both ends', () => {
  assert.equal(formatAmount(2, 3, 'clove', 'us'), '2-3 cloves')
  assert.equal(formatAmount(500, 1500, 'g', 'metric'), '0.5-1.5 kg')
  assert.equal(displayUnit(3, 'tsp', 'us'), 'tbsp')
})
