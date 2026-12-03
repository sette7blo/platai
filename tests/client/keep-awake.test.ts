import assert from 'node:assert/strict'
import test from 'node:test'

import { createKeepAwake, type NoSleepController } from '../../src/client/recipes/keep-awake.js'

class FakeNoSleep implements NoSleepController {
  enabled = false
  enables = 0
  disables = 0
  failure: Error | null = null
  get isEnabled(): boolean { return this.enabled }
  async enable(): Promise<void> {
    this.enables++
    if (this.failure) throw this.failure
    this.enabled = true
  }
  disable(): void {
    this.disables++
    this.enabled = false
  }
}

// A stand-in document: visibility and the listeners cook mode adds.
function fakeDocument(): { hidden: boolean, listeners: Map<string, () => void>, fire(type: string): void } {
  const listeners = new Map<string, () => void>()
  const doc = {
    hidden: false,
    listeners,
    addEventListener: (type: string, listener: () => void) => { listeners.set(type, listener) },
    removeEventListener: (type: string) => { listeners.delete(type) },
    fire: (type: string) => listeners.get(type)?.()
  }
  Object.defineProperty(globalThis, 'document', { configurable: true, value: doc })
  return doc
}

test('cook mode keeps the screen on once and lets it go on stop', async () => {
  const doc = fakeDocument()
  const controller = new FakeNoSleep()
  const awake = createKeepAwake(() => controller)
  assert.equal(await awake.start(), true)
  assert.equal(await awake.start(), true)
  assert.equal(controller.enables, 1)
  assert.deepEqual([...doc.listeners.keys()].sort(), ['click', 'keydown', 'touchend', 'visibilitychange'])
  awake.stop()
  awake.stop()
  assert.equal(controller.disables, 1)
  assert.equal(doc.listeners.size, 0)
})

test('a refused start stays wanted and the next tap tries again', async () => {
  const doc = fakeDocument()
  const controller = new FakeNoSleep()
  controller.failure = new Error('user activation required')
  const awake = createKeepAwake(() => controller)
  assert.equal(await awake.start(), false)
  controller.failure = null
  doc.fire('touchend')
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(controller.enables, 2)
  assert.equal(controller.isEnabled, true)
})

test('nothing is tried while the page is hidden', async () => {
  const doc = fakeDocument()
  doc.hidden = true
  const controller = new FakeNoSleep()
  const awake = createKeepAwake(() => controller)
  assert.equal(await awake.start(), false)
  assert.equal(controller.enables, 0)
  doc.hidden = false
  doc.fire('visibilitychange')
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(controller.enables, 1)
  awake.stop()
})
