import assert from 'node:assert/strict'
import test from 'node:test'

import { recipeToDraft } from '../src/server/imports/schema-org.js'
import { stepMinutes, stepsMinutes } from '../src/server/imports/step-times.js'

test('a step counts its durations, the upper end of a range', () => {
  assert.equal(stepMinutes('Cook until softened, 5 to 7 minutes. Cover and cook until soft, 10 to 15 minutes.'), 22)
  assert.equal(stepMinutes('Cook until tender, about 8 minutes.'), 8)
  assert.equal(stepMinutes('Bake 25-30 min.'), 30)
  assert.equal(stepMinutes('Bake for 1 1/2 hours, basting every 20 minutes.'), 90)
  assert.equal(stepMinutes('Simmer for half an hour.'), 30)
  assert.equal(stepMinutes('Roast for an hour.'), 60)
  assert.equal(stepMinutes('Cook 3 minutes per side.'), 6)
  assert.equal(stepMinutes('Rest 10 minutes before serving.'), 10)
  assert.equal(stepMinutes('Add the peas 5 minutes before the end.'), 0)
  assert.equal(stepMinutes('Blend for a few seconds.'), 0)
  assert.equal(stepMinutes('Preheat the oven to 200C.'), 0)
})

test('steps add up, with the time a pressure cooker takes to come up to pressure', () => {
  assert.deepEqual(stepsMinutes([{ text: 'Fry 5 minutes.' }, { text: 'Simmer 20 minutes.' }]), { minutes: 25, pressure: false })
  assert.deepEqual(stepsMinutes(['Cook on high pressure for 5 minutes, then natural release 10 minutes.']), { minutes: 25, pressure: true })
  assert.equal(stepsMinutes(['Mix and serve.']), null)
})

const node = (extra) => ({
  name: 'Broccoli Soup',
  recipeIngredient: ['1 onion, chopped', '4 cups broccoli florets'],
  recipeInstructions: ['Cook the onion until softened, 5 to 7 minutes.', 'Add the broccoli and cook about 8 minutes.'],
  ...extra
})

test('an import without times gets the steps added up and the estimated prep, flagged', () => {
  const { draft, warnings } = recipeToDraft(node({ estimatedPrepTime: 'PT15M' }))
  assert.equal(draft.cookMinutes, 15)
  assert.equal(draft.prepMinutes, 15)
  assert.equal(draft.totalMinutes, null)
  assert.ok(warnings.some((line) => /^Cook time added up from the steps \(15 min\)/.test(line)))
  assert.ok(warnings.some((line) => /^Prep time estimated \(15 min\)/.test(line)))
})

test('times the source gives are kept', () => {
  const given = recipeToDraft(node({ prepTime: 'PT10M', cookTime: 'PT20M', estimatedPrepTime: 'PT30M' })).draft
  assert.deepEqual([given.prepMinutes, given.cookMinutes], [10, 20])
  const total = recipeToDraft(node({ totalTime: 'PT40M', estimatedPrepTime: 'PT30M' })).draft
  assert.deepEqual([total.prepMinutes, total.cookMinutes, total.totalMinutes], [null, null, 40])
  const cookOnly = recipeToDraft(node({ cookTime: 'PT25M' })).draft
  assert.deepEqual([cookOnly.prepMinutes, cookOnly.cookMinutes], [null, 25])
})
