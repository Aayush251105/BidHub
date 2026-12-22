/** The answer for one request. The middleware turns it into headers, or a 429. */
export type LimitResult = {
  allowed: boolean
  limit: number
  remaining: number
  /** Seconds until this client's window restarts: when to try again if refused. */
  resetSeconds: number
}

type Window = { startedAt: number; count: number }

/**
 * Fixed window: each client may make `max` requests per window. A client's window starts
 * with its first request and restarts once it has passed.
 *
 * Known limits, chosen for simplicity:
 * - Up to 2 × max in a short burst: max at the end of one window, max at the start of the next.
 * - Counts live in this server's memory, so each server counts separately, and a restart
 *   forgets them.
 */
export function createFixedWindow({ max, windowMs }: { max: number; windowMs: number }) {
  const windows = new Map<string, Window>()
  let lastCleanup = 0

  /** Counts one request by `key`, if it is allowed. */
  function take(key: string, now = Date.now()): LimitResult {
    forgetFinishedWindows(now)

    let window = windows.get(key)
    if (!window || now >= window.startedAt + windowMs) {
      window = { startedAt: now, count: 0 }
      windows.set(key, window)
    }

    // A refused request is not counted, so it never pushes the client further over.
    const allowed = window.count < max
    if (allowed) window.count++

    return {
      allowed,
      limit: max,
      remaining: max - window.count,
      // Rounded up, so a refused client is never told to wait 0 seconds.
      resetSeconds: Math.ceil((window.startedAt + windowMs - now) / 1000),
    }
  }

  // Without this, every client ever seen would stay in memory. Once a window, at most.
  function forgetFinishedWindows(now: number) {
    if (now - lastCleanup < windowMs) return
    lastCleanup = now
    for (const [key, window] of windows) {
      if (now >= window.startedAt + windowMs) windows.delete(key)
    }
  }

  /** How many clients are being tracked, for tests. */
  function trackedClients() {
    return windows.size
  }

  return { take, trackedClients }
}
