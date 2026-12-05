// Calendar dates ('YYYY-MM-DD') and grouping for the plan pages. Pure: no DOM.

import type { MealSlot, PlanEntry } from './api.js'

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/
const DAY_MS = 86400000

function toUtc(date: string): number {
  const [, year, month, day] = DATE.exec(date) ?? []
  return Date.UTC(Number(year), Number(month) - 1, Number(day))
}

const fromUtc = (ms: number): string => new Date(ms).toISOString().slice(0, 10)

export function isDate(value: string | null): value is string {
  return typeof value === 'string' && DATE.test(value) && fromUtc(toUtc(value)) === value
}

export function addDays(date: string, days: number): string {
  return fromUtc(toUtc(date) + days * DAY_MS)
}

export function startOfWeek(date: string, weekStart: 'monday' | 'sunday'): string {
  const weekday = new Date(toUtc(date)).getUTCDay()
  const first = weekStart === 'sunday' ? 0 : 1
  return addDays(date, -((weekday - first + 7) % 7))
}

export function weekDays(from: string): string[] {
  return Array.from({ length: 7 }, (_, index) => addDays(from, index))
}

// Today's date where the household is; UTC when the zone is unknown.
export function todayIn(timeZone: string, now = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: timeZone || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
  } catch {
    return now.toISOString().slice(0, 10)
  }
}

// The week to show: ?week= moved to its week start, else the current week.
export function readWeek(value: string | null, today: string, weekStart: 'monday' | 'sunday'): string {
  return startOfWeek(isDate(value) ? value : today, weekStart)
}

export function formatDay(date: string, style: 'short' | 'long' = 'short'): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC',
    weekday: style === 'long' ? 'long' : 'short',
    day: 'numeric',
    month: style === 'long' ? 'long' : 'short'
  }).format(new Date(toUtc(date)))
}

export function formatWeek(from: string): string {
  const to = addDays(from, 6)
  const format = (date: string, withMonth: boolean): string => new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC', day: 'numeric', month: withMonth ? 'short' : undefined
  }).format(new Date(toUtc(date)))
  return from.slice(5, 7) === to.slice(5, 7) ? `${format(from, false)} - ${format(to, true)}` : `${format(from, true)} - ${format(to, true)}`
}

// A week next to the current one, in words: "This week", "Next week",
// "In 3 weeks", "2 weeks ago".
export function relativeWeek(week: string, current: string): string {
  const weeks = Math.round((toUtc(week) - toUtc(current)) / (7 * DAY_MS))
  if (weeks === 0) return 'This week'
  if (weeks === 1) return 'Next week'
  if (weeks === -1) return 'Last week'
  return weeks > 0 ? `In ${weeks} weeks` : `${-weeks} weeks ago`
}

export interface SlotGroup {
  key: string
  label: string
  entries: PlanEntry[]
}

// A day's entries under the profile's slots, in slot order. Visible slots
// always show (to add to); hidden ones only with entries; slots no longer in
// the profile come last under their key.
export function groupDay(entries: PlanEntry[], date: string, slots: MealSlot[]): SlotGroup[] {
  const day = entries.filter((entry) => entry.date === date)
  const known = slots
    .map((slot) => ({ key: slot.key, label: slot.label, hidden: slot.hidden, entries: day.filter((entry) => entry.slot === slot.key) }))
    .filter((group) => !group.hidden || group.entries.length)
    .map(({ key, label, entries: list }) => ({ key, label, entries: list }))
  const knownKeys = new Set(slots.map((slot) => slot.key))
  const others = [...new Set(day.filter((entry) => !knownKeys.has(entry.slot)).map((entry) => entry.slot))]
    .map((key) => ({ key, label: key, entries: day.filter((entry) => entry.slot === key) }))
  return [...known, ...others]
}

// Only slots with entries, for Today.
export function filledSlots(entries: PlanEntry[], date: string, slots: MealSlot[]): SlotGroup[] {
  return groupDay(entries, date, slots).filter((group) => group.entries.length)
}
