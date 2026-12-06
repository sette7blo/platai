import assert from 'node:assert/strict'
import test from 'node:test'

import { amountText, draftToPayload, emptyDraft, isUnresolved, linesFromParsed, parseAmount, type EditableLine } from '../../src/client/recipes/editor-model.js'
import { groupItems, moveInGroups, renameGroup } from '../../src/client/recipes/groups.js'
import { imageProblem } from '../../src/client/recipes/image-field.js'
import { lineSummary } from '../../src/client/recipes/ingredient-summary.js'

const line = (changes: Partial<EditableLine>): EditableLine =>
  ({ group: null, amount: '', unit: '', food: '', note: '', optional: false, original: null, ...changes })

test('amounts round-trip between numbers and text', () => {
  assert.equal(amountText(1.5, null), '1 1/2')
  assert.equal(amountText(2, 3), '2-3')
  assert.equal(amountText(0.3, null), '0.3')
  assert.equal(amountText(null, null), '')
  assert.deepEqual(parseAmount('1 1/2'), { quantity: 1.5, quantityMax: null })
  assert.deepEqual(parseAmount('2-3'), { quantity: 2, quantityMax: 3 })
  assert.deepEqual(parseAmount('2 to 3'), { quantity: 2, quantityMax: 3 })
  assert.deepEqual(parseAmount('0,5'), { quantity: 0.5, quantityMax: null })
  assert.deepEqual(parseAmount(' '), { quantity: null, quantityMax: null })
  assert.equal(parseAmount('3-2'), null)
  assert.equal(parseAmount('a few'), null)
  assert.equal(parseAmount('1/0'), null)
})

test('pasted headings become groups for the lines after them', () => {
  const parsed = [
    { quantity: 2, quantityMax: null, unit: 'cup', food: 'flour', note: null, optional: false, original: '2 cups flour' },
    { quantity: null, quantityMax: null, unit: null, food: null, note: 'For the sauce', optional: false, original: 'For the sauce:' },
    { quantity: 1, quantityMax: null, unit: 'tbsp', food: 'butter', note: null, optional: true, original: '1 tbsp butter (optional)' }
  ]
  const lines = linesFromParsed(parsed, 'Dough')
  assert.deepEqual(lines.map((item) => [item.group, item.amount, item.unit, item.food, item.optional]), [
    ['Dough', '2', 'cup', 'flour', false],
    ['For the sauce', '1', 'tbsp', 'butter', true]
  ])
})

test('lines without a food are unresolved unless they are a plain note', () => {
  assert.equal(isUnresolved(line({ food: 'salt' })), false)
  assert.equal(isUnresolved(line({ note: 'a little of everything' })), false)
  assert.equal(isUnresolved(line({ amount: '2', note: 'of those' })), true)
  assert.equal(isUnresolved(line({})), true)
})

test('the payload trims, drops empty rows and reports problems by field', () => {
  const draft = {
    ...emptyDraft(), name: '  Soup ', tags: 'winter, , Quick', prepMinutes: '10', cookMinutes: 'x', rating: '4',
    ingredients: [line({}), line({ amount: '2-3', unit: 'clove', food: 'garlic', group: ' ' }), line({ amount: 'lots', food: 'salt' })],
    steps: [{ group: null, text: '  Boil. ' }, { group: 'Serve', text: ' ' }]
  }
  const { payload, problems } = draftToPayload(draft)
  assert.equal(payload.name, 'Soup')
  assert.deepEqual(payload.tags, ['winter', 'Quick'])
  assert.equal(payload.prepMinutes, 10)
  assert.equal(payload.rating, 4)
  assert.equal(payload.description, null)
  assert.deepEqual(payload.steps, [{ group: null, text: 'Boil.' }])
  assert.equal((payload.ingredients as unknown[]).length, 2)
  assert.deepEqual((payload.ingredients as Array<Record<string, unknown>>)[0], {
    group: null, quantity: 2, quantityMax: 3, unit: 'clove', food: 'garlic', note: null, optional: false, original: null
  })
  assert.match(problems.cookMinutes, /whole minutes/)
  assert.match(problems.ingredients, /^Line 3: the amount "lots"/)
  assert.equal(draftToPayload({ ...emptyDraft(), servings: '0' }).problems.servings, 'Servings must be a number above 0.')
  assert.ok(draftToPayload(emptyDraft()).problems.name)
})

test('moving across a group edge changes the group, not the order', () => {
  const items = [{ group: null, id: 1 }, { group: 'Sauce', id: 2 }, { group: 'Sauce', id: 3 }]
  assert.deepEqual(moveInGroups(items, 1, -1), [{ group: null, id: 1 }, { group: null, id: 2 }, { group: 'Sauce', id: 3 }])
  assert.deepEqual(moveInGroups(items, 2, -1).map((item) => item.id), [1, 3, 2])
  assert.equal(moveInGroups(items, 0, -1), items)
  assert.deepEqual(groupItems(renameGroup(items, 1, 'Dressing')).map((run) => [run.group, run.items.length]), [[null, 1], ['Dressing', 2]])
  assert.deepEqual(groupItems(renameGroup(items, 1, null)).map((run) => run.items.length), [3])
})

test('images are checked for type and size before upload', () => {
  assert.equal(imageProblem({ type: 'image/png', size: 1000 }), null)
  assert.match(imageProblem({ type: 'image/gif', size: 1000 }) ?? '', /JPEG/)
  assert.match(imageProblem({ type: 'image/jpeg', size: 11 * 1024 * 1024 }) ?? '', /10 MB/)
})

test('a closed ingredient row reads like the recipe', () => {
  assert.equal(lineSummary(line({ amount: '2', unit: 'tbsp', food: 'flour', note: 'sifted' })), '2 tbsp flour, sifted')
  assert.equal(lineSummary(line({ amount: '2', unit: 'cup', food: 'rice' })), '2 cups rice')
  assert.equal(lineSummary(line({ amount: '1', unit: 'cup', food: 'milk' })), '1 cup milk')
  assert.equal(lineSummary(line({ amount: '1-2', unit: 'clove', food: 'garlic' })), '1-2 cloves garlic')
  assert.equal(lineSummary(line({ unit: 'to-taste', food: 'salt' })), 'salt, to taste')
  assert.equal(lineSummary(line({ food: 'black pepper' })), 'black pepper')
  assert.equal(lineSummary(line({ amount: '2', food: 'garlic clove', foodPlural: 'garlic cloves' })), '2 garlic cloves')
  assert.equal(lineSummary(line({ amount: '1', food: 'garlic clove', foodPlural: 'garlic cloves' })), '1 garlic clove')
  assert.equal(lineSummary(line({ note: 'a pinch of love' })), 'a pinch of love')
  assert.equal(lineSummary(line({})), '')
})
