import NoSleep from 'nosleep.js'

// Keeps the screen on while cooking, the way Setrai does during a workout:
// NoSleep.js uses the Wake Lock API, or a silent video where it is missing
// (plain HTTP, older iOS). The video is made with the page, so a tap can
// start it at once, and every tap while cooking retries a refused play, as
// does coming back to the page.
//
// iOS lists a paused video with sound on the lock screen as "No Sleep", so
// the video is unloaded, not just paused, when cook mode ends and whenever
// the page is hidden (phone locked, other app); a fresh one is made for the
// next tap.

export interface NoSleepController {
  readonly isEnabled: boolean
  readonly noSleepVideo?: HTMLVideoElement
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
  let controller = createController()
  let wanted = false
  let pending: Promise<boolean> | null = null

  const release = (): void => {
    controller.disable()
    const video = controller.noSleepVideo
    if (!video) return
    video.replaceChildren()
    video.removeAttribute('src')
    video.load()
    controller = createController()
  }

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
  const onVisibility = (): void => {
    if (document.hidden) release()
    else retry()
  }

  return {
    start() {
      if (!wanted) {
        wanted = true
        document.addEventListener('click', retry, true)
        document.addEventListener('touchend', retry, true)
        document.addEventListener('keydown', retry, true)
        document.addEventListener('visibilitychange', onVisibility)
      }
      return enable()
    },
    stop() {
      if (!wanted) return
      wanted = false
      document.removeEventListener('click', retry, true)
      document.removeEventListener('touchend', retry, true)
      document.removeEventListener('keydown', retry, true)
      document.removeEventListener('visibilitychange', onVisibility)
      release()
    }
  }
}
