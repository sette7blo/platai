import NoSleep from 'nosleep.js'

// Keeps the screen on while cooking, the way Setrai does during a workout:
// NoSleep.js uses the Wake Lock API, or a silent video where it is missing
// (plain HTTP, older iOS). The video is made with the page, so a tap can
// start it at once, and every tap while cooking retries a refused or paused
// play, as does coming back to the page.

export interface NoSleepController {
  readonly isEnabled: boolean
  enable(): Promise<unknown>
  disable(): void
}

export interface KeepAwake {
  // Turns cook mode on; true when the screen is kept on now. When refused it
  // stays wanted and is retried on the next tap, until stop().
  start(): Promise<boolean>
  stop(): void
}

const NoSleepClass = NoSleep as unknown as new () => NoSleepController

export function createKeepAwake(createController: () => NoSleepController = () => new NoSleepClass()): KeepAwake {
  const controller = createController()
  let wanted = false
  let pending: Promise<boolean> | null = null

  // Called straight from a tap, with nothing awaited before the play.
  const enable = (): Promise<boolean> => {
    if (!wanted || document.hidden) return Promise.resolve(false)
    if (controller.isEnabled) return Promise.resolve(true)
    if (pending) return pending
    pending = controller.enable()
      .then(() => true, () => false)
      .finally(() => { pending = null })
    return pending
  }
  const retry = (): void => { void enable() }

  return {
    start() {
      if (!wanted) {
        wanted = true
        document.addEventListener('click', retry, true)
        document.addEventListener('touchend', retry, true)
        document.addEventListener('keydown', retry, true)
        document.addEventListener('visibilitychange', retry)
      }
      return enable()
    },
    stop() {
      if (!wanted) return
      wanted = false
      document.removeEventListener('click', retry, true)
      document.removeEventListener('touchend', retry, true)
      document.removeEventListener('keydown', retry, true)
      document.removeEventListener('visibilitychange', retry)
      controller.disable()
    }
  }
}
