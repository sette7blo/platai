import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'

import { openDatabase } from '../src/server/db/connection.js'
import { createProfileService } from '../src/server/profile/service.js'
import { createProfileRoutes } from '../src/server/profile/routes.js'
import { DEFAULT_PROFILE } from '../src/server/profile/fields.js'

async function withProfile(run, options) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'platai-profile-'))
  const db = openDatabase(path.join(directory, 'test.db'))
  try {
    const service = createProfileService(db, options)
    return await run({ db, service, routes: createProfileRoutes(service) })
  } finally {
    db.close()
    fs.rmSync(directory, { recursive: true, force: true })
  }
}

function request(method, body) {
  const req = Readable.from(body === undefined ? [] : [JSON.stringify(body)])
  const headers = body === undefined ? {} : { 'content-type': 'application/json' }
  return Object.assign(req, { method, headers })
}

function response() {
  return {
    statusCode: 200,
    headers: {},
    body: '',
    setHeader(name, value) { this.headers[name.toLowerCase()] = value },
    writeHead(status) { this.statusCode = status },
    end(body = '') { this.body = body }
  }
}

const url = (pathname) => new URL(`http://platai.test${pathname}`)

function rejects(service, input, field) {
  assert.throws(() => service.updateProfile(input), (error) => {
    assert.equal(error.statusCode, 400)
    assert.match(error.message, new RegExp(field))
    return true
  })
}

test('a fresh profile returns every default', () => withProfile(({ service }) => {
  assert.deepEqual(service.getProfile(), DEFAULT_PROFILE)
  assert.deepEqual(Object.keys(DEFAULT_PROFILE).sort(), [
    'addCheckedGroceriesToPantry', 'defaultServings', 'displayName', 'mealSlots',
    'removeUsedFromPantry', 'timeZone', 'unitSystem', 'weekStart'
  ])
  assert.equal(service.getTimeZone(), 'UTC')
  assert.equal(service.getUnitSystem(), 'original')
  assert.equal(service.getWeekStart(), 'monday')
  assert.deepEqual(service.getMealSlots().map((slot) => slot.key), ['breakfast', 'lunch', 'dinner', 'snack'])
}))

test('a partial update changes only the fields it names', () => withProfile(({ service }) => {
  service.updateProfile({ unitSystem: 'us', displayName: '  Home  ' })
  const profile = service.updateProfile({ weekStart: 'sunday', unknownField: 'ignored' })
  assert.equal(profile.unitSystem, 'us')
  assert.equal(profile.displayName, 'Home')
  assert.equal(profile.weekStart, 'sunday')
  assert.equal(profile.defaultServings, 2)
  assert.deepEqual(profile.mealSlots, DEFAULT_PROFILE.mealSlots)
  assert.ok(!('unknownField' in profile))
}))

test('an invalid field rejects the whole update', () => withProfile(({ service }) => {
  rejects(service, { unitSystem: 'us', weekStart: 'friday' }, 'weekStart')
  assert.equal(service.getUnitSystem(), 'original')
  assert.equal(service.updateProfile({ unitSystem: 'metric' }).unitSystem, 'metric')
  assert.equal(service.updateProfile({ unitSystem: 'original' }).unitSystem, 'original')
}))

test('each field is validated', () => withProfile(({ service }) => {
  rejects(service, { displayName: 5 }, 'displayName')
  rejects(service, { displayName: 'x'.repeat(81) }, 'displayName')
  rejects(service, { timeZone: 'Mars/Olympus' }, 'timeZone')
  rejects(service, { unitSystem: 'imperial' }, 'unitSystem')
  rejects(service, { weekStart: 'saturday' }, 'weekStart')
  rejects(service, { defaultServings: 0 }, 'defaultServings')
  rejects(service, { defaultServings: 51 }, 'defaultServings')
  rejects(service, { defaultServings: '2' }, 'defaultServings')
  rejects(service, { addCheckedGroceriesToPantry: 'yes' }, 'addCheckedGroceriesToPantry')
  rejects(service, { removeUsedFromPantry: 'sometimes' }, 'removeUsedFromPantry')

  const slot = (key, label = 'Slot', hidden = false) => ({ key, label, hidden })
  rejects(service, { mealSlots: [] }, 'mealSlots')
  rejects(service, { mealSlots: Array.from({ length: 9 }, (_, i) => slot(`s${i}`)) }, 'mealSlots')
  rejects(service, { mealSlots: [slot('Brunch')] }, 'mealSlots')
  rejects(service, { mealSlots: [slot('a'), slot('a')] }, 'mealSlots')
  rejects(service, { mealSlots: [slot('a', 'x'.repeat(31))] }, 'mealSlots')
  rejects(service, { mealSlots: [slot('a', '  ')] }, 'mealSlots')
  rejects(service, { mealSlots: [slot('a', 'A', true)] }, 'meal slot')

  assert.deepEqual(service.getProfile(), DEFAULT_PROFILE)
}))

test('valid values are stored', () => withProfile(({ service }) => {
  const profile = service.updateProfile({
    timeZone: 'Europe/Rome',
    defaultServings: 3.5,
    addCheckedGroceriesToPantry: false,
    removeUsedFromPantry: 'always',
    mealSlots: [{ key: 'brunch', label: 'Brunch' }, { key: 'late-dinner', label: 'Late dinner', hidden: true }]
  })
  assert.equal(profile.timeZone, 'Europe/Rome')
  assert.equal(service.getTimeZone(), 'Europe/Rome')
  assert.equal(profile.defaultServings, 3.5)
  assert.equal(profile.addCheckedGroceriesToPantry, false)
  assert.equal(profile.removeUsedFromPantry, 'always')
  assert.deepEqual(profile.mealSlots, [
    { key: 'brunch', label: 'Brunch', hidden: false },
    { key: 'late-dinner', label: 'Late dinner', hidden: true }
  ])
  assert.equal(service.updateProfile({ timeZone: '' }).timeZone, '')
  assert.equal(service.getTimeZone(), 'UTC')
}))

test('a stored value that no longer validates falls back to its default', () => withProfile(({ db, service }) => {
  db.prepare("INSERT INTO settings (key, value) VALUES ('profile.unitSystem', '\"furlongs\"')").run()
  db.prepare("INSERT INTO settings (key, value) VALUES ('profile.weekStart', 'not json')").run()
  assert.equal(service.getUnitSystem(), 'original')
  assert.equal(service.getWeekStart(), 'monday')
}))

test('today() follows the profile time zone across a date boundary', async () => {
  const now = () => new Date('2026-12-02T23:30:00Z')
  await withProfile(({ service }) => {
    assert.equal(service.today(), '2026-12-02')
    service.updateProfile({ timeZone: 'Europe/Rome' })
    assert.equal(service.today(), '2026-12-03')
    service.updateProfile({ timeZone: 'America/Los_Angeles' })
    assert.equal(service.today(), '2026-12-02')
  }, { now })
})

test('the routes read and update the profile', () => withProfile(async ({ routes }) => {
  const get = response()
  assert.equal(await routes.handle(request('GET'), get, url('/api/profile')), true)
  assert.deepEqual(JSON.parse(get.body).profile, DEFAULT_PROFILE)

  const patch = response()
  await routes.handle(request('PATCH', { unitSystem: 'us' }), patch, url('/api/profile'))
  assert.equal(patch.statusCode, 200)
  assert.equal(JSON.parse(patch.body).profile.unitSystem, 'us')

  await assert.rejects(
    routes.handle(request('PATCH', { unitSystem: 'cubits' }), response(), url('/api/profile')),
    (error) => error.statusCode === 400 && /unitSystem/.test(error.message)
  )

  const other = response()
  await routes.handle(request('DELETE'), other, url('/api/profile'))
  assert.equal(other.statusCode, 405)

  assert.equal(await routes.handle(request('GET'), response(), url('/api/profiles')), false)
}))
