// Keeps the screen on while cooking. The Wake Lock API needs a secure
// context, and Platai is often reached over plain HTTP on the home network,
// so a silent video stands in where the API is missing or refused.
//
// The video follows NoSleep.js, because Safari on iOS only keeps the display
// awake for a video that plays with sound and does not loop: it is not muted
// (its audio track is silent) and it is looped by hand, jumping back before
// the end. Unmuted playback needs a tap, so a play that fails after the page
// comes back to the foreground waits for the next touch.

export interface KeepAwake {
  start(): Promise<boolean>
  stop(): void
}

function silentVideo(): HTMLVideoElement {
  const video = document.createElement('video')
  video.setAttribute('title', 'Cook mode')
  video.setAttribute('playsinline', '')
  video.append(
    Object.assign(document.createElement('source'), { src: '/nosleep.webm', type: 'video/webm' }),
    Object.assign(document.createElement('source'), { src: '/nosleep.mp4', type: 'video/mp4' }))
  video.addEventListener('timeupdate', () => {
    if (video.currentTime > 0.5) video.currentTime = Math.random() * 0.5
  })
  return video
}

export function createKeepAwake(): KeepAwake {
  let wanted = false
  let lock: WakeLockSentinel | null = null
  let video: HTMLVideoElement | null = null

  const requestLock = async (): Promise<boolean> => {
    if (!('wakeLock' in navigator)) return false
    try {
      const sentinel = await navigator.wakeLock.request('screen')
      if (!wanted) {
        void sentinel.release()
        return false
      }
      lock = sentinel
      sentinel.addEventListener('release', () => { if (lock === sentinel) lock = null })
      return true
    } catch {
      return false
    }
  }

  const playVideo = async (): Promise<boolean> => {
    video ??= silentVideo()
    try {
      await video.play()
      return true
    } catch {
      return false
    }
  }

  // A play refused for want of a tap is retried on the next one.
  const onTouch = (): void => {
    if (wanted && !lock && video?.paused) void video.play().catch(() => undefined)
  }

  const acquire = async (): Promise<boolean> => (await requestLock()) || (wanted && await playVideo())

  // The system drops a wake lock and pauses media when the page is hidden.
  const onVisible = (): void => {
    if (wanted && !lock && document.visibilityState === 'visible') void acquire()
  }

  const stop = (): void => {
    wanted = false
    document.removeEventListener('visibilitychange', onVisible)
    document.removeEventListener('pointerdown', onTouch, true)
    void lock?.release().catch(() => undefined)
    lock = null
    if (video) {
      video.pause()
      video.removeAttribute('src')
      video.replaceChildren()
      video.load()
      video = null
    }
  }

  return {
    async start() {
      if (wanted) return true
      wanted = true
      document.addEventListener('visibilitychange', onVisible)
      document.addEventListener('pointerdown', onTouch, true)
      const on = await acquire()
      if (!on) stop()
      return on
    },
    stop
  }
}
