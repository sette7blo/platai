import assert from 'node:assert/strict'
import test from 'node:test'

import { formatAmount, mergeKey, mergeParts, writtenName } from '../src/server/groceries/merge.js'

const part = (foodId, quantity, unit, entryId = 1) => ({ foodId, quantity, unit, source: { entryId, recipeId: 1, date: '2026-03-03' } })
const amounts = (groups) => groups.map((group) => [group.foodId, group.quantity, group.unit])

test('the merge key is the food and how its amounts combine', () => {
  assert.equal(mergeKey(1, 2, 'cup'), '1:volume')
  assert.equal(mergeKey(1, 2, 'tbsp'), '1:volume')
  assert.equal(mergeKey(1, 200, 'g'), '1:mass')
  assert.equal(mergeKey(1, 3, null), '1:count')
  assert.equal(mergeKey(1, 2, 'can'), '1:unit:can')
  assert.equal(mergeKey(1, null, null), '1:some')
  assert.equal(mergeKey(1, 1, 'pinch'), '1:some')
})

test('one source keeps its own unit', () => {
  assert.deepEqual(amounts(mergeParts([part(1, 1500, 'g')])), [[1, 1500, 'g']])
  assert.deepEqual(amounts(mergeParts([part(1, 6, 'tbsp')])), [[1, 6, 'tbsp']])
})

test('a sum takes the largest unit that went into it, moved up when it reaches a larger one', () => {
  assert.deepEqual(amounts(mergeParts([part(1, 1, 'cup'), part(1, 8, 'tbsp', 2)])), [[1, 1.5, 'cup']])
  assert.deepEqual(amounts(mergeParts([part(1, 500, 'g'), part(1, 700, 'g', 2)])), [[1, 1.2, 'kg']])
  assert.deepEqual(amounts(mergeParts([part(1, 8, 'tbsp'), part(1, 8, 'tbsp', 2)])), [[1, 1, 'cup']])
  // Metric and US units still sum by dimension; the largest unit decides.
  assert.deepEqual(amounts(mergeParts([part(1, 1, 'cup'), part(1, 100, 'ml', 2)])).map(([, q, u]) => [Math.round(q * 100) / 100, u]), [[1.42, 'cup']])
})

test('weight and volume stay separate lines of the same food', () => {
  assert.deepEqual(amounts(mergeParts([part(1, 200, 'g'), part(1, 1, 'cup', 2)])), [[1, 200, 'g'], [1, 1, 'cup']])
})

test('counts sum, count units only with the same unit', () => {
  assert.deepEqual(amounts(mergeParts([part(1, 3, null), part(1, 2, null, 2)])), [[1, 5, null]])
  assert.deepEqual(amounts(mergeParts([part(1, 1, 'can'), part(1, 2, 'can', 2), part(1, 1, 'jar', 3)])), [[1, 3, 'can'], [1, 1, 'jar']])
})

test('lines without an amount become one "some" line per food', () => {
  const groups = mergeParts([part(1, null, null), part(1, 1, 'pinch', 2), part(2, null, null)])
  assert.deepEqual(amounts(groups), [[1, null, null], [2, null, null]])
  assert.equal(groups[0].sources.length, 2)
})

test('sources are kept once per plan entry', () => {
  const groups = mergeParts([part(1, 1, 'cup', 7), part(1, 1, 'tbsp', 7), part(1, 1, 'cup', 8)])
  assert.deepEqual(groups[0].sources.map((source) => source.entryId), [7, 8])
})

test('amounts are shown in the profile unit system', () => {
  assert.equal(formatAmount(1.5, 'cup', 'original'), '1 1/2 cups')
  assert.equal(formatAmount(680, 'g', 'original'), '680 g')
  assert.equal(formatAmount(3, null, 'original'), '3')
  assert.equal(formatAmount(null, null, 'metric'), '')
  assert.match(formatAmount(1.5, 'cup', 'metric'), / ml$/)
})

test('the written name drops preparation words and prefers a plural', () => {
  assert.equal(writtenName(['minced garlic']), 'garlic')
  assert.equal(writtenName(['tomato', 'tomatoes']), 'tomatoes')
  assert.equal(writtenName(['salt', 'salt']), 'salt')
  assert.equal(writtenName(['large eggs']), 'eggs')
  assert.equal(writtenName([null, undefined]), null)
  const groups = mergeParts([{ ...part(1, 1, 'can'), foodText: 'tomato' }, { ...part(1, 2, 'can', 2), foodText: 'chopped tomatoes' }])
  assert.equal(groups[0].written, 'tomatoes')
})
