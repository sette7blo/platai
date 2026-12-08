import assert from 'node:assert/strict'
import test from 'node:test'

import type { IngredientLine, Recipe } from '../../src/client/recipes/api.js'
import { cardLines } from '../../src/client/recipes/recipe-card-image.js'
import { ingredientText, recipeShareText, recipeTime } from '../../src/client/recipes/recipe-text.js'

function line(changes: Partial<IngredientLine>): IngredientLine {
  return { group: null, quantity: null, quantityMax: null, unit: null, foodId: 1, food: null, foodPlural: null, note: null, optional: false, original: null, ...changes }
}

function recipe(changes: Partial<Recipe> = {}): Recipe {
  return {
    id: 1, slug: 'pancakes', name: 'Pancakes', description: 'Fluffy.', servings: 2,
    prepMinutes: 10, cookMinutes: 15, totalMinutes: null, category: 'breakfast', cuisine: null, tags: [],
    image: null, favourite: false, rating: null, calories: null, caloriesEstimated: false, archived: false,
    lastCooked: null, cookCount: 0, createdAt: '2026-12-01', updatedAt: '2026-12-01',
    yieldText: null, sourceUrl: null, sourceName: null, notes: 'Grandma likes them thin.',
    ingredients: [
      line({ quantity: 200, unit: 'g', food: 'flour', note: 'sifted' }),
      line({ quantity: 2, food: 'egg', foodPlural: 'eggs' }),
      line({ group: 'To serve', food: 'maple syrup', optional: true })
    ],
    steps: [{ group: null, text: 'Whisk.' }, { group: null, text: 'Fry.' }, { group: 'To serve', text: 'Pour the syrup.' }],
    ...changes
  }
}

test('the text has the name, scaled ingredients under their groups and numbered steps', () => {
  const text = recipeShareText(recipe(), 4, 'original')
  assert.equal(text, [
    'Pancakes',
    '4 servings · 25 min',
    'Ingredients\n- 400 g flour, sifted\n- 4 eggs\nTo serve:\n- maple syrup (optional)',
    'Steps\n1. Whisk.\n2. Fry.\nTo serve:\n3. Pour the syrup.'
  ].join('\n\n'))
})

test('personal notes never leave, and only a web source link is added', () => {
  assert.doesNotMatch(recipeShareText(recipe(), 2, 'original'), /Grandma/)
  assert.match(recipeShareText(recipe({ sourceUrl: 'https://example.com/pancakes' }), 2, 'original'), /\n\nSource: https:\/\/example\.com\/pancakes$/)
  assert.doesNotMatch(recipeShareText(recipe({ sourceUrl: 'javascript:alert(1)' }), 2, 'original'), /Source/)
})

test('a recipe without ingredients or steps still reads cleanly', () => {
  assert.equal(recipeShareText(recipe({ ingredients: [], steps: [], prepMinutes: null, cookMinutes: null }), 1, 'original'), 'Pancakes\n\n1 serving')
})

test('free lines and times read as written', () => {
  assert.equal(ingredientText(line({ foodId: null, original: 'a pinch of love' }), 'original'), 'a pinch of love')
  assert.equal(recipeTime({ prepMinutes: null, cookMinutes: null, totalMinutes: 90 }), '1 h 30 min')
  assert.equal(recipeTime({ prepMinutes: null, cookMinutes: null, totalMinutes: null }), '')
})

test('card lines fill one column, then two, then end with how many are left out', () => {
  const lines = (count: number): string[] => Array.from({ length: count }, (_, index) => `line ${index + 1}`)
  assert.deepEqual(cardLines(lines(3), 4), { columns: [lines(3)], more: null })
  assert.deepEqual(cardLines(lines(6), 4).columns.map((column) => column.length), [4, 2])
  const full = cardLines(lines(11), 4)
  assert.deepEqual(full.columns.map((column) => column.length), [4, 3])
  assert.equal(full.more, 'and 4 more')
  assert.deepEqual(cardLines(lines(3), 0), { columns: [], more: null })
})

test('an amount without a quantity follows the food, and the card can leave notes out', () => {
  assert.equal(ingredientText(line({ food: 'salt and pepper', unit: 'to-taste' }), 'original'), 'salt and pepper, to taste')
  assert.equal(ingredientText(line({ quantity: 200, unit: 'g', food: 'flour', note: 'sifted' }), 'original', { notes: false }), '200 g flour')
})
