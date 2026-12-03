// Keeps the screen on while cooking. The Wake Lock API needs a secure
// context, and Platai is often reached over plain HTTP on the home network,
// so a muted, looping, silent video stands in where the API is missing or
// refused: browsers do not dim the screen while a video plays.

export interface KeepAwake {
  start(): Promise<boolean>
  stop(): void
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
    if (!video) {
      video = document.createElement('video')
      video.muted = true
      video.loop = true
      video.setAttribute('muted', '')
      video.setAttribute('playsinline', '')
      video.setAttribute('aria-hidden', 'true')
      video.className = 'keep-awake-video'
      video.append(
        Object.assign(document.createElement('source'), { src: '/nosleep.webm', type: 'video/webm' }),
        Object.assign(document.createElement('source'), { src: '/nosleep.mp4', type: 'video/mp4' }))
      document.body.append(video)
    }
    try {
      await video.play()
      return true
    } catch {
      video.remove()
      video = null
      return false
    }
  }

  const acquire = async (): Promise<boolean> => (await requestLock()) || (wanted && await playVideo())

  // The system drops a wake lock when the page is hidden; take it again.
  const onVisible = (): void => {
    if (wanted && !lock && document.visibilityState === 'visible') void acquire()
  }

  return {
    async start() {
      if (wanted) return true
      wanted = true
      document.addEventListener('visibilitychange', onVisible)
      const on = await acquire()
      if (!on) this.stop()
      return on
    },
    stop() {
      wanted = false
      document.removeEventListener('visibilitychange', onVisible)
      void lock?.release().catch(() => undefined)
      lock = null
      if (video) {
        video.pause()
        video.remove()
        video = null
      }
    }
  }
}
