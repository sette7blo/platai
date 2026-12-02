import type { MealSlot } from './api.js'

// Pure edits of the meal slot list; the form sends the result to the server.

export function moveSlot(slots: MealSlot[], index: number, delta: number): MealSlot[] {
  const target = index + delta
  if (index < 0 || index >= slots.length || target < 0 || target >= slots.length) return slots
  const next = [...slots]
  const [slot] = next.splice(index, 1)
  next.splice(target, 0, slot)
  return next
}

export function renameSlot(slots: MealSlot[], index: number, label: string): MealSlot[] {
  return slots.map((slot, i) => (i === index ? { ...slot, label: label.trim() } : slot))
}

export function toggleSlot(slots: MealSlot[], index: number, hidden: boolean): MealSlot[] {
  return slots.map((slot, i) => (i === index ? { ...slot, hidden } : slot))
}

// The server refuses a list with no visible slot; say so before asking.
export function slotProblem(slots: MealSlot[]): string | null {
  if (slots.some((slot) => !slot.label)) return 'Every meal slot needs a name.'
  if (slots.every((slot) => slot.hidden)) return 'At least one meal slot must stay visible.'
  return null
}

export function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || ''
  } catch {
    return ''
  }
}

export function timeZones(current: string): string[] {
  let zones: string[] = []
  try {
    zones = Intl.supportedValuesOf('timeZone')
  } catch {
    zones = []
  }
  if (!zones.includes('UTC')) zones = ['UTC', ...zones]
  if (current && !zones.includes(current)) zones = [current, ...zones]
  return zones
}
