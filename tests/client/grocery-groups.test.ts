import assert from 'node:assert/strict'
import test from 'node:test'

import type { GroceryLine } from '../../src/client/groceries/api.js'
import { detailText, groupLines, isStale, lineText, pantryLines, sourceNames } from '../../src/client/groceries/groups.js'

let nextId = 1
function line(food: string | null, category: string, changes: Partial<GroceryLine> = {}): GroceryLine {
  return {
    id: nextId++, foodId: food ? 1 : null, food, category, quantity: 1, unit: null, display: '1',
    text: food ?? '', checked: false, manual: false, sources: [], pantry: false, pantryHas: null, ...changes
  }
}

test('lines are grouped in aisle order with checked lines last in their group', () => {
  const lines = [
    line('salt', 'spices'),
    line('apple', 'produce', { checked: true }),
    line('banana', 'produce'),
    line(null, 'mystery', { text: 'batteries' }),
    line('carrot', 'produce')
  ]
  const groups = groupLines(lines)
  assert.deepEqual(groups.map((group) => group.label), ['Produce', 'Spices', 'Other'])
  assert.deepEqual(groups[0].items.map((item) => item.food), ['banana', 'carrot', 'apple'])
  // A pending check counts before the server has it.
  const pending = groupLines(lines, (item) => item.food === 'banana' || item.checked)
  assert.deepEqual(pending[0].items.map((item) => item.food), ['carrot', 'apple', 'banana'])
})

test('a line reads as amount and food, or as typed', () => {
  assert.equal(lineText(line('flour', 'pantry', { display: '2 1/2 cups' })), '2 1/2 cups flour')
  assert.equal(lineText(line('salt', 'spices', { display: '' })), 'salt')
  assert.equal(lineText(line('lemon', 'produce', { manual: true, text: '2 lemons' })), '2 lemons')
  assert.equal(lineText(line(null, 'other', { text: 'batteries' })), 'batteries')
})

test('source names come once each, in order', () => {
  const names = new Map([[1, 'Pancakes'], [2, 'Bread'], [3, 'Pancakes']])
  const sources = [1, 2, 3, 9].map((entryId) => ({ entryId, recipeId: 1, date: '2026-03-03' }))
  assert.deepEqual(sourceNames({ sources }, names), ['Pancakes', 'Bread'])
})

test('a generated line is stale when none of its plan entries is planned any more', () => {
  const source = (entryId: number) => ({ entryId, recipeId: 1, date: '2026-03-03' })
  const planned = new Set([1])
  assert.equal(isStale(line('egg', 'dairy', { sources: [source(2)] }), planned), true)
  assert.equal(isStale(line('egg', 'dairy', { sources: [source(1), source(2)] }), planned), false)
  assert.equal(isStale(line('egg', 'dairy', { sources: [source(2)], manual: true }), planned), false)
  assert.equal(isStale(line(null, 'other', { sources: [] }), planned), false)
})

test('pantry lines have their own section, unchecked first', () => {
  const lines = [
    line('egg', 'dairy', { pantry: true, checked: true }),
    line('milk', 'dairy'),
    line('garlic', 'produce', { pantry: true }),
    line('rice', 'pantry', { pantry: true })
  ]
  assert.deepEqual(groupLines(lines).flatMap((group) => group.items.map((item) => item.food)), ['milk'])
  assert.deepEqual(pantryLines(lines).map((item) => item.food), ['garlic', 'rice', 'egg'])
  assert.deepEqual(pantryLines(lines, (item) => item.food === 'garlic').map((item) => item.food), ['egg', 'rice', 'garlic'])
})

test('the detail line says what the pantry has, then the recipes', () => {
  assert.equal(detailText(line('flour', 'pantry', { pantryHas: '1 cup' }), ['Pancakes', 'Bread']), 'Pantry has 1 cup \u00b7 Pancakes, Bread')
  assert.equal(detailText(line('flour', 'pantry'), ['Pancakes']), 'Pancakes')
  assert.equal(detailText(line('flour', 'pantry', { pantryHas: '1 cup' }), []), 'Pantry has 1 cup')
  assert.equal(detailText(line('flour', 'pantry'), []), '')
})
