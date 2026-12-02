import { createSettingsRepository } from '../db/repositories/settings.js'
import { DEFAULT_PROFILE, isTimeZone, normalizeProfileUpdate, readStoredField } from './fields.js'

const FIELDS = Object.keys(DEFAULT_PROFILE)
const keyFor = (field) => `profile.${field}`

// The calendar date of an instant in a time zone, as YYYY-MM-DD.
export function dateInTimeZone(instant, timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(instant)
  const part = (type) => parts.find((item) => item.type === type).value
  return `${part('year')}-${part('month')}-${part('day')}`
}

export function createProfileService(db, { now = () => new Date() } = {}) {
  const repository = createSettingsRepository(db)

  function getProfile() {
    const stored = repository.getMany(FIELDS.map(keyFor))
    return Object.fromEntries(FIELDS.map((field) => [field, readStoredField(field, stored[keyFor(field)])]))
  }

  // Validates every field before writing any of them.
  function updateProfile(input) {
    const changes = normalizeProfileUpdate(input)
    const entries = Object.entries(changes).map(([field, value]) => [keyFor(field), value])
    if (entries.length) repository.setMany(entries)
    return getProfile()
  }

  function getTimeZone() {
    const zone = getProfile().timeZone
    return zone && isTimeZone(zone) ? zone : 'UTC'
  }

  return {
    getProfile,
    updateProfile,
    getTimeZone,
    getUnitSystem: () => getProfile().unitSystem,
    getWeekStart: () => getProfile().weekStart,
    getMealSlots: () => getProfile().mealSlots,
    today: () => dateInTimeZone(now(), getTimeZone())
  }
}
