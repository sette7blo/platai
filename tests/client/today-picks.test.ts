import assert from 'node:assert/strict'
import test from 'node:test'

import { cookAgain } from '../../src/client/plan/today-picks.js'
import type { RecipeSummary } from '../../src/client/recipes/api.js'

const recipe = (name: string, changes: Partial<RecipeSummary> = {}): RecipeSummary => ({
  id: 1, slug: name.toLowerCase(), name, description: null, servings: 4, prepMinutes: null, cookMinutes: null, totalMinutes: null,
  category: 'main', cuisine: null, tags: [], image: null, favourite: false, rating: null, calories: null, caloriesEstimated: false,
  archived: false, lastCooked: null, cookCount: 0, createdAt: '', updatedAt: '', ...changes
})

test('Today suggests favourites not cooked lately, longest ago first', () => {
  const picks = cookAgain([
    recipe('Soup', { lastCooked: '2026-12-01' }),
    recipe('Curry', { favourite: true, lastCooked: '2026-11-01' }),
    recipe('Chili', { favourite: true }),
    recipe('Stew', { favourite: true, lastCooked: '2026-12-03T18:00:00Z' }),
    recipe('Salad', { lastCooked: '2026-10-01' }),
    recipe('Pie', { archived: true }),
    recipe('Bake')
  ], '2026-12-05')
  assert.deepEqual(picks.map((pick) => pick.name), ['Chili', 'Curry', 'Bake', 'Salad'])
})

test('Today suggests nothing from an empty library', () => {
  assert.deepEqual(cookAgain([], '2026-12-05'), [])
})
