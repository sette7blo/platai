import assert from 'node:assert/strict'
import test from 'node:test'

import { findUrl } from '../../src/client/imports/shared-url.js'
import { draftFromImport } from '../../src/client/recipes/editor-model.js'

test('a shared page gives its first web address', () => {
  assert.equal(findUrl('https://example.com/soup'), 'https://example.com/soup')
  assert.equal(findUrl(null, 'Try this soup! https://example.com/soup?x=1.'), 'https://example.com/soup?x=1')
  assert.equal(findUrl('', 'nothing here', '(https://example.com/a)'), 'https://example.com/a')
  assert.equal(findUrl('ftp://example.com', undefined), '')
})

test('an import draft becomes an editor draft with defaults for missing fields', () => {
  const draft = draftFromImport({
    name: 'Soup',
    servings: 2,
    tags: 'not a list',
    ingredients: [{ quantity: 2, unit: 'cup', food: 'stock', original: '2 cups stock' }, { group: 'Top', note: 'croutons' }],
    steps: ['Boil.', { group: 'Serve', text: 'Ladle.' }]
  })
  assert.equal(draft.name, 'Soup')
  assert.equal(draft.servings, '2')
  assert.equal(draft.category, 'other')
  assert.equal(draft.tags, '')
  assert.equal(draft.favourite, false)
  assert.deepEqual(draft.ingredients.map((line) => [line.group, line.amount, line.unit, line.food, line.note, line.optional]), [
    [null, '2', 'cup', 'stock', '', false],
    ['Top', '', '', '', 'croutons', false]
  ])
  assert.deepEqual(draft.steps, [{ group: null, text: 'Boil.' }, { group: 'Serve', text: 'Ladle.' }])
})
