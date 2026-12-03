import assert from 'node:assert/strict'
import test from 'node:test'

import { createCheckQueue } from '../../src/client/groceries/check-queue.js'

// A controllable server and clock.
function harness(options: { retryable?: (error: unknown) => boolean } = {}) {
  const calls: Array<{ id: number, checked: boolean, resolve: () => void, reject: (error: unknown) => void }> = []
  const timers: Array<{ run: () => void, ms: number, cleared: boolean }> = []
  const dropped: number[] = []
  let changes = 0
  const queue = createCheckQueue({
    send: (id, checked) => new Promise<void>((resolve, reject) => { calls.push({ id, checked, resolve, reject }) }),
    retryable: options.retryable ?? (() => true),
    onChange: () => { changes++ },
    onDropped: (id) => { dropped.push(id) },
    setTimer: (run, ms) => {
      const timer = { run, ms, cleared: false }
      timers.push(timer)
      return timer
    },
    clearTimer: (handle) => { (handle as { cleared: boolean }).cleared = true }
  })
  const settle = () => new Promise((resolve) => setImmediate(resolve))
  const fire = async () => {
    const timer = timers.filter((entry) => !entry.cleared).at(-1)
    assert.ok(timer, 'a retry is scheduled')
    timer.cleared = true
    timer.run()
    await settle()
  }
  return { queue, calls, timers, dropped, settle, fire, changes: () => changes }
}

test('a check is sent at once and forgotten once saved', async () => {
  const { queue, calls, settle, changes } = harness()
  queue.set(1, true)
  assert.equal(calls.length, 1)
  assert.deepEqual([calls[0].id, calls[0].checked], [1, true])
  assert.equal(queue.wanted(1), true)
  assert.equal(queue.state(1), 'saving')
  calls[0].resolve()
  await settle()
  assert.equal(queue.wanted(1), undefined)
  assert.equal(queue.state(1), null)
  assert.ok(changes() >= 2)
})

test('a failed save shows as unsaved and is retried with growing delays', async () => {
  const { queue, calls, timers, settle, fire } = harness()
  queue.set(1, true)
  calls[0].reject(new Error('offline'))
  await settle()
  assert.equal(queue.state(1), 'unsaved')
  assert.equal(queue.wanted(1), true)
  assert.equal(timers.at(-1)?.ms, 1000)

  await fire()
  assert.equal(calls.length, 2)
  calls[1].reject(new Error('offline'))
  await settle()
  assert.equal(timers.at(-1)?.ms, 2000)

  await fire()
  calls[2].reject(new Error('offline'))
  await settle()
  assert.equal(timers.at(-1)?.ms, 4000)

  await fire()
  calls[3].resolve()
  await settle()
  assert.equal(queue.state(1), null)
})

test('the delay stops growing at the maximum', async () => {
  const { queue, calls, timers, settle, fire } = harness()
  queue.set(1, true)
  for (let i = 0; i < 8; i++) {
    calls.at(-1)?.reject(new Error('offline'))
    await settle()
    if (i < 7) await fire()
  }
  assert.equal(timers.at(-1)?.ms, 30000)
})

test('flush retries waiting changes at once', async () => {
  const { queue, calls, timers, settle } = harness()
  queue.set(1, true)
  queue.set(2, false)
  calls[0].reject(new Error('offline'))
  calls[1].reject(new Error('offline'))
  await settle()
  queue.flush()
  assert.equal(calls.length, 4)
  assert.ok(timers.every((timer) => timer.cleared))
})

test('a tap while saving sends the newer value after', async () => {
  const { queue, calls, settle } = harness()
  queue.set(1, true)
  queue.set(1, false)
  assert.equal(calls.length, 1)
  assert.equal(queue.wanted(1), false)
  calls[0].resolve()
  await settle()
  assert.equal(calls.length, 2)
  assert.equal(calls[1].checked, false)
  calls[1].resolve()
  await settle()
  assert.equal(queue.wanted(1), undefined)
})

test('a refused change is dropped, not retried', async () => {
  const { queue, calls, timers, dropped, settle } = harness({ retryable: () => false })
  queue.set(7, true)
  calls[0].reject(new Error('Grocery line not found'))
  await settle()
  assert.deepEqual(dropped, [7])
  assert.equal(queue.state(7), null)
  assert.equal(timers.length, 0)
})

test('dispose cancels retries and ignores late answers', async () => {
  const { queue, calls, timers, settle } = harness()
  queue.set(1, true)
  calls[0].reject(new Error('offline'))
  await settle()
  queue.dispose()
  assert.ok(timers.every((timer) => timer.cleared))
  queue.set(2, true)
  assert.equal(calls.length, 1)
})
