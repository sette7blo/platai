// Profile fields, their defaults and validation. instruction.md section 12.

export const DEFAULT_MEAL_SLOTS = [
  { key: 'breakfast', label: 'Breakfast', hidden: false },
  { key: 'lunch', label: 'Lunch', hidden: false },
  { key: 'dinner', label: 'Dinner', hidden: false },
  { key: 'snack', label: 'Snack', hidden: false }
]

export const DEFAULT_PROFILE = {
  displayName: '',
  // IANA zone deciding which day a meal belongs to. Empty until the web app
  // sets it from the browser; treated as UTC.
  timeZone: '',
  unitSystem: 'original',
  weekStart: 'monday',
  defaultServings: 2,
  mealSlots: DEFAULT_MEAL_SLOTS,
  addCheckedGroceriesToPantry: true,
  removeUsedFromPantry: 'ask'
}

const SLOT_KEY = /^[a-z0-9-]{1,30}$/

function invalid(message) {
  return Object.assign(new Error(message), { statusCode: 400 })
}

export function isTimeZone(zone) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone })
    return true
  } catch {
    return false
  }
}

function text(value, field, max) {
  if (typeof value !== 'string') throw invalid(`${field} must be text`)
  const trimmed = value.trim()
  if (trimmed.length > max) throw invalid(`${field} must be at most ${max} characters`)
  return trimmed
}

function oneOf(value, field, allowed) {
  if (!allowed.includes(value)) throw invalid(`${field} must be one of: ${allowed.join(', ')}`)
  return value
}

function boolean(value, field) {
  if (typeof value !== 'boolean') throw invalid(`${field} must be true or false`)
  return value
}

function mealSlots(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 8) {
    throw invalid('mealSlots must be a list of 1 to 8 slots')
  }
  const keys = new Set()
  const slots = value.map((slot) => {
    if (!slot || typeof slot !== 'object' || Array.isArray(slot)) throw invalid('Each meal slot must be an object')
    if (typeof slot.key !== 'string' || !SLOT_KEY.test(slot.key)) {
      throw invalid('mealSlots key must be 1-30 lowercase letters, digits or dashes')
    }
    if (keys.has(slot.key)) throw invalid(`mealSlots key "${slot.key}" is used twice`)
    keys.add(slot.key)
    const label = text(slot.label, 'mealSlots label', 30)
    if (!label) throw invalid('mealSlots label is required')
    const hidden = slot.hidden === undefined ? false : boolean(slot.hidden, 'mealSlots hidden')
    return { key: slot.key, label, hidden }
  })
  if (slots.every((slot) => slot.hidden)) throw invalid('At least one meal slot must be visible')
  return slots
}

const NORMALIZERS = {
  displayName: (value) => text(value, 'displayName', 80),
  timeZone: (value) => {
    const zone = text(value, 'timeZone', 64)
    if (zone && !isTimeZone(zone)) throw invalid('timeZone must be a valid IANA time zone')
    return zone
  },
  unitSystem: (value) => oneOf(value, 'unitSystem', ['original', 'metric', 'us']),
  weekStart: (value) => oneOf(value, 'weekStart', ['monday', 'sunday']),
  defaultServings: (value) => {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 1 || value > 50) {
      throw invalid('defaultServings must be a number from 1 to 50')
    }
    return Math.round(value * 100) / 100
  },
  mealSlots,
  addCheckedGroceriesToPantry: (value) => boolean(value, 'addCheckedGroceriesToPantry'),
  removeUsedFromPantry: (value) => oneOf(value, 'removeUsedFromPantry', ['ask', 'always', 'never'])
}

// Returns the normalized known fields of an update; unknown fields are ignored.
export function normalizeProfileUpdate(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw invalid('Profile update must be an object')
  }
  const result = {}
  for (const [field, normalize] of Object.entries(NORMALIZERS)) {
    if (Object.hasOwn(input, field)) result[field] = normalize(input[field])
  }
  return result
}

// A stored value that no longer validates (edited by hand, older format)
// falls back to the default instead of breaking every page.
export function readStoredField(field, value) {
  if (value === undefined) return DEFAULT_PROFILE[field]
  try {
    return NORMALIZERS[field](value)
  } catch {
    return DEFAULT_PROFILE[field]
  }
}
