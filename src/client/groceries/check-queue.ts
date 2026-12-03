// Saves check-offs in the background so a tap in a shop with poor signal
// never waits: the box flips at once, the request follows, and a failed one
// is retried with backoff while the page is open and as soon as the
// connection returns. Pure: no DOM; timers and sending are passed in.

export type CheckState = 'saving' | 'unsaved'

export interface CheckQueueOptions {
  send: (id: number, checked: boolean) => Promise<void>
  // True when retrying may help (no connection, server error); a refusal
  // such as a deleted line drops the change.
  retryable: (error: unknown) => boolean
  onChange: () => void
  onDropped?: (id: number, error: unknown) => void
  setTimer?: (run: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
  baseDelay?: number
  maxDelay?: number
}

export interface CheckQueue {
  set(id: number, checked: boolean): void
  // The checked value waiting to be saved, if any.
  wanted(id: number): boolean | undefined
  state(id: number): CheckState | null
  // Retries every waiting change now (the connection came back).
  flush(): void
  dispose(): void
}

interface Pending {
  checked: boolean
  failures: number
  sending: boolean
  timer: unknown
}

export function createCheckQueue(options: CheckQueueOptions): CheckQueue {
  const setTimer = options.setTimer ?? ((run, ms) => setTimeout(run, ms))
  const clearTimer = options.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>))
  const base = options.baseDelay ?? 1000
  const max = options.maxDelay ?? 30000
  const pending = new Map<number, Pending>()
  let disposed = false

  function delay(failures: number): number {
    return Math.min(max, base * 2 ** (failures - 1))
  }

  function send(id: number): void {
    const entry = pending.get(id)
    if (!entry || entry.sending || disposed) return
    if (entry.timer !== null) {
      clearTimer(entry.timer)
      entry.timer = null
    }
    entry.sending = true
    const value = entry.checked
    options.send(id, value).then(() => {
      if (disposed) return
      entry.sending = false
      // Tapped again while this was on its way: save the newer value.
      if (entry.checked !== value) {
        send(id)
        return
      }
      pending.delete(id)
      options.onChange()
    }, (error: unknown) => {
      if (disposed) return
      entry.sending = false
      if (!options.retryable(error)) {
        pending.delete(id)
        options.onDropped?.(id, error)
        options.onChange()
        return
      }
      entry.failures++
      entry.timer = setTimer(() => {
        entry.timer = null
        send(id)
      }, delay(entry.failures))
      options.onChange()
    })
  }

  return {
    set(id, checked) {
      if (disposed) return
      const entry = pending.get(id)
      if (entry) {
        entry.checked = checked
        if (!entry.sending) send(id)
      } else {
        pending.set(id, { checked, failures: 0, sending: false, timer: null })
        send(id)
      }
      options.onChange()
    },
    wanted: (id) => pending.get(id)?.checked,
    state(id) {
      const entry = pending.get(id)
      if (!entry) return null
      return entry.failures > 0 ? 'unsaved' : 'saving'
    },
    flush() {
      for (const [id, entry] of pending) {
        if (!entry.sending) send(id)
      }
    },
    dispose() {
      disposed = true
      for (const entry of pending.values()) {
        if (entry.timer !== null) clearTimer(entry.timer)
      }
      pending.clear()
    }
  }
}
