// Cooking time added up from the steps, for an imported recipe that gives
// none: "cook until softened, 5 to 7 minutes" counts 7. Pure.

const NUMBER_WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fifteen: 15, twenty: 20, thirty: 30, forty: 40, 'forty-five': 45, sixty: 60 }
const NUMBER = String.raw`(\d+(?:[.,]\d+)?(?:\s+\d\/\d)?|\d\/\d|½|${Object.keys(NUMBER_WORDS).join('|')})`
const UNIT = String.raw`(hours?|hrs?|h|minutes?|mins?|m)\b`
// "5 to 7 minutes", "5-7 min", "about 8 minutes", "1 1/2 hours", "an hour".
const DURATION = new RegExp(String.raw`(?:${NUMBER}\s*(?:-|–|to|or)\s*)?${NUMBER}\s*${UNIT}`, 'gi')
// Times inside other times, or not spent cooking: "every 5 minutes", "for
// the last 10 minutes", "5 minutes before the end", "up to 2 hours ahead".
const SKIP_BEFORE = /\b(?:every|each|last|final|first|up to|within|at least)\s+$/i
const SKIP_AFTER = /^\s*(?:before the end|before it is done|ahead|in advance|later|apart|intervals?)\b/i
// "3 minutes per side" is twice that.
const PER_SIDE = /^\s*(?:per side|on each side|each side|a side)\b/i
const PRESSURE = /\b(?:high|low) pressure\b|\bpressure[- ]cook/i
// Recipes rarely count the time a pressure cooker takes to come up to
// pressure; it is about 10 minutes.
export const PRESSURE_UP_MINUTES = 10

function number(value) {
  if (!value) return null
  const word = NUMBER_WORDS[value.toLowerCase()]
  if (word) return word
  if (value === '½') return 0.5
  const [whole, fraction] = value.replace(',', '.').split(/\s+/)
  const part = (text) => text.includes('/') ? Number(text.split('/')[0]) / Number(text.split('/')[1]) : Number(text)
  return part(whole) + (fraction ? part(fraction) : 0)
}

// The minutes one step takes: its durations added, the upper end of a range.
export function stepMinutes(text) {
  let minutes = 0
  for (const match of String(text ?? '').matchAll(DURATION)) {
    const before = text.slice(0, match.index)
    const after = text.slice(match.index + match[0].length)
    if (SKIP_BEFORE.test(before) || SKIP_AFTER.test(after)) continue
    const amount = Math.max(number(match[1]) ?? 0, number(match[2]) ?? 0)
    if (!(amount > 0)) continue
    const sides = PER_SIDE.test(after) ? 2 : 1
    minutes += (/^h/i.test(match[3]) ? amount * 60 : amount) * sides
  }
  // "half an hour" reads as "an hour" above; count it as 30.
  minutes -= (String(text ?? '').match(/\bhalf an hour\b/gi) ?? []).length * 30
  return Math.round(minutes)
}

// { minutes, pressure } for the steps, or null when they name no time.
export function stepsMinutes(steps) {
  const texts = steps.map((step) => typeof step === 'string' ? step : step?.text ?? '')
  const minutes = texts.reduce((sum, text) => sum + stepMinutes(text), 0)
  if (!minutes) return null
  const pressure = texts.some((text) => PRESSURE.test(text))
  return { minutes: minutes + (pressure ? PRESSURE_UP_MINUTES : 0), pressure }
}
