import assert from 'node:assert/strict'
import test from 'node:test'

import { mergeQuestion } from '../../src/client/settings/foods.js'
import { moveSlot, renameSlot, slotProblem, timeZones, toggleSlot } from '../../src/client/settings/meal-slots.js'

const slots = [
  { key: 'breakfast', label: 'Breakfast', hidden: false },
  { key: 'lunch', label: 'Lunch', hidden: false },
  { key: 'dinner', label: 'Dinner', hidden: false }
]

test('slots move up and down within the list', () => {
  assert.deepEqual(moveSlot(slots, 2, -1).map((slot) => slot.key), ['breakfast', 'dinner', 'lunch'])
  assert.deepEqual(moveSlot(slots, 0, 1).map((slot) => slot.key), ['lunch', 'breakfast', 'dinner'])
  assert.equal(moveSlot(slots, 0, -1), slots)
  assert.equal(moveSlot(slots, 2, 1), slots)
  assert.deepEqual(slots.map((slot) => slot.key), ['breakfast', 'lunch', 'dinner'])
})

test('slots are renamed and hidden without changing the others', () => {
  assert.deepEqual(renameSlot(slots, 1, '  Midday ')[1], { key: 'lunch', label: 'Midday', hidden: false })
  assert.equal(toggleSlot(slots, 0, true)[0].hidden, true)
  assert.equal(toggleSlot(slots, 0, true)[1].hidden, false)
})

test('a list without names or without visible slots is a problem', () => {
  assert.equal(slotProblem(slots), null)
  assert.match(slotProblem(renameSlot(slots, 0, ' ')) ?? '', /name/)
  assert.match(slotProblem(slots.map((slot) => ({ ...slot, hidden: true }))) ?? '', /visible/)
})

test('time zones include UTC and the current value', () => {
  const zones = timeZones('Mars/Base')
  assert.equal(zones[0], 'Mars/Base')
  assert.ok(zones.includes('UTC'))
  assert.ok(timeZones('').includes('Europe/Rome'))
})

test('settings rows summarize the profile in one line', async () => {
  const { householdSummary, pantrySummary, slotsSummary } = await import('../../src/client/settings/page.js')
  const profile = {
    displayName: 'Home', timeZone: 'UTC', unitSystem: 'us' as const, weekStart: 'sunday' as const, defaultServings: 4,
    mealSlots: [{ key: 'breakfast', label: 'Breakfast', hidden: true }, { key: 'dinner', label: 'Dinner', hidden: false }],
    addCheckedGroceriesToPantry: false
  }
  assert.equal(householdSummary(profile), 'Home · US units · weeks start Sunday · 4 servings')
  assert.equal(householdSummary({ ...profile, displayName: '', unitSystem: 'metric' }), 'Metric · weeks start Sunday · 4 servings')
  assert.equal(householdSummary({ ...profile, displayName: '', unitSystem: 'original' }), 'Units as written · weeks start Sunday · 4 servings')
  assert.equal(slotsSummary(profile), 'Dinner')
  assert.equal(slotsSummary({ ...profile, mealSlots: [] }), 'No visible meals')
  assert.equal(pantrySummary(profile), 'Filled by hand')
  assert.equal(pantrySummary({ ...profile, addCheckedGroceriesToPantry: true }), 'Fills from checked groceries')
})

test('the appearance row names the chosen theme', async () => {
  const { appearanceSummary } = await import('../../src/client/settings/page.js')
  assert.equal(appearanceSummary('system'), 'Match the device')
  assert.equal(appearanceSummary('dark'), 'Dark')
})

test('the merge question names both foods', () => {
  const food = (id: number, name: string) => ({ id, name, category: 'produce', recipes: 1 })
  const question = mergeQuestion(food(1, 'scallion'), food(2, 'green onion'))
  assert.match(question, /^Merge "scallion" into "green onion"\?/)
  assert.match(question, /"scallion" is deleted/)
})
