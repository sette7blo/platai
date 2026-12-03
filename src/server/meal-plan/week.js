// Calendar arithmetic on 'YYYY-MM-DD' strings. Dates are handled as UTC
// midnights so the server's own time zone never shifts a day.

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/
const DAY_MS = 24 * 60 * 60 * 1000
const WEEK_START_DAY = { sunday: 0, monday: 1 }

function toUtc(date) {
  const [, year, month, day] = DATE.exec(date)
  return Date.UTC(Number(year), Number(month) - 1, Number(day))
}

function fromUtc(ms) {
  return new Date(ms).toISOString().slice(0, 10)
}

export function isDate(value) {
  if (typeof value !== 'string' || !DATE.test(value)) return false
  return fromUtc(toUtc(value)) === value
}

export function addDays(date, days) {
  return fromUtc(toUtc(date) + days * DAY_MS)
}

// Whole days from `from` to `to`; negative when `to` is earlier.
export function daysBetween(from, to) {
  return Math.round((toUtc(to) - toUtc(from)) / DAY_MS)
}

// The first day of the week containing `date`.
export function startOfWeek(date, weekStart = 'monday') {
  const weekday = new Date(toUtc(date)).getUTCDay()
  const offset = (weekday - (WEEK_START_DAY[weekStart] ?? 1) + 7) % 7
  return addDays(date, -offset)
}
