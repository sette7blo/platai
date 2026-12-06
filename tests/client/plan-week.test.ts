import assert from 'node:assert/strict'
import test from 'node:test'

import type { MealSlot, PlanEntry } from '../../src/client/plan/api.js'
import { addDays, filledSlots, formatDay, formatWeek, groupDay, isDate, readWeek, relativeWeek, startOfWeek, todayIn, weekDays } from '../../src/client/plan/week.js'

const SLOTS: MealSlot[] = [
  { key: 'breakfast', label: 'Breakfast', hidden: false },
  { key: 'lunch', label: 'Lunch', hidden: false },
  { key: 'dinner', label: 'Dinner', hidden: false },
  { key: 'snack', label: 'Snack', hidden: true }
]

function entry(id: number, date: string, slot: string): PlanEntry {
  return { id, date, slot, position: id, servings: null, note: `note ${id}`, recipe: null, cooked: false }
}

test('weeks start on the profile day, across months and years', () => {
  assert.equal(startOfWeek('2026-03-01', 'monday'), '2026-02-23')
  assert.equal(startOfWeek('2026-03-01', 'sunday'), '2026-03-01')
  assert.equal(startOfWeek('2027-01-02', 'monday'), '2026-12-28')
  assert.deepEqual(weekDays('2026-12-28').slice(3), ['2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03'])
  assert.equal(addDays('2024-02-28', 1), '2024-02-29')
})

test('the week parameter is moved to its week start, and a bad one is ignored', () => {
  assert.equal(readWeek('2026-03-04', '2026-06-10', 'monday'), '2026-03-02')
  assert.equal(readWeek('2026-02-31', '2026-06-10', 'monday'), '2026-06-08')
  assert.equal(readWeek(null, '2026-06-10', 'sunday'), '2026-06-07')
  assert.equal(isDate('2026-13-01'), false)
})

test('today follows the profile time zone', () => {
  const instant = new Date('2026-03-02T23:30:00Z')
  assert.equal(todayIn('Pacific/Auckland', instant), '2026-03-03')
  assert.equal(todayIn('America/Los_Angeles', instant), '2026-03-02')
  assert.equal(todayIn('', instant), '2026-03-02')
  assert.equal(todayIn('Not/AZone', instant), '2026-03-02')
})

test('days and weeks are labelled without the device time zone shifting them', () => {
  assert.equal(formatDay('2026-03-02'), 'Mon 2 Mar')
  assert.equal(formatDay('2026-03-02', 'long'), 'Monday 2 March')
  assert.equal(formatWeek('2026-03-02'), '2 \u2013 8 Mar')
  assert.equal(formatWeek('2026-03-30'), '30 Mar \u2013 5 Apr')
  assert.equal(relativeWeek('2026-03-02', '2026-03-02'), 'This week')
  assert.equal(relativeWeek('2026-03-09', '2026-03-02'), 'Next week')
  assert.equal(relativeWeek('2026-02-23', '2026-03-02'), 'Last week')
  assert.equal(relativeWeek('2026-03-30', '2026-03-02'), 'In 4 weeks')
  assert.equal(relativeWeek('2026-02-16', '2026-03-02'), '2 weeks ago')
})

test('a day groups entries by slot order, hidden slots only when used, unknown slots last', () => {
  const entries = [entry(1, '2026-03-02', 'dinner'), entry(2, '2026-03-02', 'supper'), entry(3, '2026-03-02', 'breakfast'), entry(4, '2026-03-03', 'lunch')]
  assert.deepEqual(groupDay(entries, '2026-03-02', SLOTS).map((group) => [group.key, group.entries.map((item) => item.id)]), [
    ['breakfast', [3]], ['lunch', []], ['dinner', [1]], ['supper', [2]]
  ])
  const withSnack = [...entries, entry(5, '2026-03-02', 'snack')]
  assert.deepEqual(groupDay(withSnack, '2026-03-02', SLOTS).map((group) => group.key), ['breakfast', 'lunch', 'dinner', 'snack', 'supper'])
  assert.deepEqual(filledSlots(entries, '2026-03-03', SLOTS).map((group) => group.key), ['lunch'])
})
