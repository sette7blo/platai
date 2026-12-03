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

// A stand-in for the NoSleep video: counts unloads.
class FakeVideoNoSleep extends FakeNoSleep {
  unloads = 0
  readonly noSleepVideo = {
    replaceChildren: () => undefined,
    removeAttribute: () => undefined,
    load: () => { this.unloads++ }
  } as unknown as HTMLVideoElement
}

test('the video is unloaded when cook mode ends, so iOS drops it from the lock screen', async () => {
  fakeDocument()
  const made: FakeVideoNoSleep[] = []
  const awake = createKeepAwake(() => { made.push(new FakeVideoNoSleep()); return made[made.length - 1] })
  await awake.start()
  awake.stop()
  assert.equal(made[0].unloads, 1)
  assert.equal(made[0].disables, 1)
  assert.equal(made.length, 2)
})

test('hiding the page unloads the video and the next tap plays a fresh one', async () => {
  const doc = fakeDocument()
  const made: FakeVideoNoSleep[] = []
  const awake = createKeepAwake(() => { made.push(new FakeVideoNoSleep()); return made[made.length - 1] })
  assert.equal(await awake.start(), true)
  doc.hidden = true
  doc.fire('visibilitychange')
  assert.equal(made[0].unloads, 1)
  assert.equal(made.length, 2)
  doc.hidden = false
  made[1].failure = new Error('user activation required')
  doc.fire('visibilitychange')
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(made[1].isEnabled, false)
  made[1].failure = null
  doc.fire('touchend')
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(made[1].isEnabled, true)
  awake.stop()
})

test('with the Wake Lock API there is no video to unload', async () => {
  const doc = fakeDocument()
  let made = 0
  const awake = createKeepAwake(() => { made++; return new FakeNoSleep() })
  await awake.start()
  doc.hidden = true
  doc.fire('visibilitychange')
  awake.stop()
  assert.equal(made, 1)
})
