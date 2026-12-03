import assert from 'node:assert/strict'
import test from 'node:test'

import {
  canConvert, convert, displayAmount, findUnit, formatFraction, formatQuantity, getUnit, listUnits
} from '../src/server/ingredients/units.js'

test('every unit belongs to a dimension, and weights and volumes have a factor', () => {
  const dimensions = new Set(['mass', 'volume', 'count', 'none'])
  for (const unit of listUnits()) {
    assert.ok(dimensions.has(unit.dimension), unit.key)
    if (unit.dimension === 'mass' || unit.dimension === 'volume') assert.ok(unit.factor > 0, unit.key)
    else assert.equal(unit.factor, undefined, unit.key)
  }
  for (const key of ['g', 'kg', 'oz', 'lb', 'ml', 'l', 'tsp', 'tbsp', 'cup', 'fl-oz', 'pint', 'quart',
    'piece', 'clove', 'can', 'slice', 'bunch', 'pinch', 'to-taste']) {
    assert.ok(getUnit(key), key)
  }
  assert.equal(getUnit('pinch').dimension, 'none')
})

test('aliases are case-insensitive and accept plurals and periods', () => {
  const cases = {
    Tablespoons: 'tbsp', tbsp: 'tbsp', 'Tbsp.': 'tbsp', T: 'tbsp', t: 'tsp', TSP: 'tsp',
    teaspoon: 'tsp', Cups: 'cup', 'c.': 'cup', grams: 'g', KG: 'kg', 'lbs.': 'lb', Ounces: 'oz',
    'fl oz': 'fl-oz', 'fl. oz.': 'fl-oz', 'fluid ounces': 'fl-oz', litre: 'l', mL: 'ml',
    cloves: 'clove', Cans: 'can', bunches: 'bunch', pinches: 'pinch', 'to taste': 'to-taste'
  }
  for (const [alias, key] of Object.entries(cases)) assert.equal(findUnit(alias), key, alias)
  assert.equal(findUnit('large'), null)
  assert.equal(findUnit('tablespoonful'), null)
  assert.equal(findUnit(null), null)
})

test('convert is exact within a dimension', () => {
  assert.equal(convert(1, 'kg', 'g'), 1000)
  assert.equal(convert(1, 'lb', 'oz'), 16)
  assert.equal(convert(3, 'tsp', 'tbsp'), 1)
  assert.equal(convert(16, 'tbsp', 'cup'), 1)
  assert.equal(convert(2, 'cup', 'pint'), 1)
  assert.equal(convert(2, 'pint', 'quart'), 1)
  assert.equal(convert(8, 'fl-oz', 'cup'), 1)
  assert.equal(convert(1, 'oz', 'g'), 28.349523125)
  assert.equal(convert(2, 'clove', 'clove'), 2)
})

test('convert throws across dimensions and between count units', () => {
  assert.equal(canConvert('g', 'ml'), false)
  assert.throws(() => convert(1, 'g', 'ml'), /Cannot convert g to ml/)
  assert.throws(() => convert(1, 'cup', 'lb'))
  assert.throws(() => convert(1, 'clove', 'piece'))
  assert.throws(() => convert(1, 'pinch', 'tsp'))
  assert.throws(() => convert(1, 'g', 'stone'))
})

test('amounts move to a larger unit when sensible', () => {
  assert.deepEqual(displayAmount(1000, 'g', 'metric'), { quantity: 1, unit: 'kg' })
  assert.deepEqual(displayAmount(500, 'g', 'metric'), { quantity: 500, unit: 'g' })
  assert.deepEqual(displayAmount(0.5, 'kg', 'metric'), { quantity: 500, unit: 'g' })
  assert.deepEqual(displayAmount(3, 'tsp', 'us'), { quantity: 1, unit: 'tbsp' })
  assert.deepEqual(displayAmount(4, 'tbsp', 'us'), { quantity: 0.25, unit: 'cup' })
  assert.deepEqual(displayAmount(2, 'tbsp', 'us'), { quantity: 2, unit: 'tbsp' })
  assert.deepEqual(displayAmount(2, 'pint', 'us'), { quantity: 2, unit: 'pint' })
  assert.deepEqual(displayAmount(3, 'clove', 'us'), { quantity: 3, unit: 'clove' })
})

test('as written keeps every amount in its own unit', () => {
  assert.deepEqual(displayAmount(3, 'tsp', 'original'), { quantity: 3, unit: 'tsp' })
  assert.deepEqual(displayAmount(1000, 'g', 'original'), { quantity: 1000, unit: 'g' })
  assert.equal(formatQuantity(24, 'oz', 'original'), '24 oz')
  assert.equal(formatQuantity(1.5, 'cup', 'original'), '1 1/2 cups')
  assert.equal(formatQuantity(250, 'ml', 'original'), '250 ml')
})

test('friendly fractions', () => {
  assert.equal(formatFraction(1 / 3), '1/3')
  assert.equal(formatFraction(0.333), '1/3')
  assert.equal(formatFraction(1.5), '1 1/2')
  assert.equal(formatFraction(0.125), '1/8')
  assert.equal(formatFraction(2), '2')
  assert.equal(formatFraction(0.99), '1')
  assert.equal(formatFraction(0.02), '0.02')
})

test('formatQuantity uses fractions for US units and decimals for metric', () => {
  assert.equal(formatQuantity(1 / 3, 'cup', 'us'), '1/3 cup')
  assert.equal(formatQuantity(1.5, 'tsp', 'us'), '1 1/2 tsp')
  assert.equal(formatQuantity(2, 'cup', 'us'), '2 cups')
  assert.equal(formatQuantity(250, 'g', 'metric'), '250 g')
  assert.equal(formatQuantity(1500, 'g', 'metric'), '1.5 kg')
  assert.equal(formatQuantity(1000, 'g', 'metric'), '1 kg')
  assert.equal(formatQuantity(1.25, 'kg', 'metric'), '1.25 kg')
  assert.equal(formatQuantity(3.333, 'g', 'metric'), '3.3 g')
  assert.equal(formatQuantity(0.333, 'tsp', 'us'), '1/3 tsp')
  assert.equal(formatQuantity(2, 'clove', 'metric'), '2 cloves')
  assert.equal(formatQuantity(1, 'can', 'us'), '1 can')
  assert.equal(formatQuantity(null, 'to-taste', 'metric'), 'to taste')
  assert.equal(formatQuantity(3, null, 'metric'), '3')
  assert.equal(formatQuantity(2, 'handfuls of', 'us'), '2 handfuls of')
})

test('formatQuantity converts weights and volumes to the profile unit system', () => {
  assert.equal(formatQuantity(16, 'oz', 'metric'), '454 g')
  assert.equal(formatQuantity(1, 'cup', 'metric'), '237 ml')
  assert.equal(formatQuantity(1000, 'ml', 'us'), '4 1/4 cups')
  assert.equal(formatQuantity(15, 'ml', 'us'), '1 tbsp')
  assert.equal(formatQuantity(454, 'g', 'us'), '1 lb')
  assert.equal(formatQuantity(1, 'cup', undefined), '1 cup')
})
