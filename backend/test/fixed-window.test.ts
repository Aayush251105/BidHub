/**
 * Tests the fixed-window counter on its own, with no HTTP: each client may make `max`
 * requests per window. Times are passed in, so nothing waits for a real clock.
 *
 * Edge cases:
 * - The first request is allowed, and `remaining` counts down to 0.
 * - Exactly `max` requests are allowed; the next one is refused.
 * - Refused requests are not counted: once the window restarts, the client has the full `max`.
 * - Each client has its own count.
 * - One millisecond before the window ends: still refused.
 * - Exactly when the window ends: a new window, allowed again.
 * - A client's window starts at its own first request, not at a shared clock tick.
 * - `resetSeconds` is rounded up, so a refused client is never told to wait 0 seconds.
 * - The known trade-off: `max` at the end of one window and `max` at the start of the next
 *   are all allowed, so 2 × max can get through in a moment.
 * - Finished windows are forgotten, so clients that stop sending do not stay in memory.
 */
import { expect, test } from 'vitest'
import { createFixedWindow } from '../src/rate-limit/fixed-window.ts'

const MINUTE = 60_000
const start = Date.parse('2026-12-22T12:00:00.000Z')
const later = (ms: number) => start + ms

/** Sends `count` requests by `key` at `now`, and returns how many were allowed. */
function send(limiter: ReturnType<typeof createFixedWindow>, key: string, count: number, now: number) {
  let allowed = 0
  for (let i = 0; i < count; i++) if (limiter.take(key, now).allowed) allowed++
  return allowed
}

test('the first request is allowed, and remaining counts down', () => {
  const limiter = createFixedWindow({ max: 3, windowMs: MINUTE })

  expect(limiter.take('asha', start)).toEqual({ allowed: true, limit: 3, remaining: 2, resetSeconds: 60 })
  expect(limiter.take('asha', start).remaining).toBe(1)
  expect(limiter.take('asha', start).remaining).toBe(0)
})

test('exactly max requests are allowed, and the next is refused', () => {
  const limiter = createFixedWindow({ max: 10, windowMs: MINUTE })

  expect(send(limiter, 'asha', 10, start)).toBe(10)
  expect(limiter.take('asha', later(1000))).toEqual({
    allowed: false,
    limit: 10,
    remaining: 0,
    resetSeconds: 59,
  })
})

test('refused requests are not counted', () => {
  const limiter = createFixedWindow({ max: 2, windowMs: MINUTE })

  send(limiter, 'asha', 2, start)
  expect(send(limiter, 'asha', 50, later(1000))).toBe(0)

  // Had the 50 refusals been counted, the next window would start already over the limit.
  expect(send(limiter, 'asha', 2, later(MINUTE))).toBe(2)
})

test('each client has its own count', () => {
  const limiter = createFixedWindow({ max: 2, windowMs: MINUTE })

  send(limiter, 'asha', 2, start)
  expect(limiter.take('asha', start).allowed).toBe(false)
  expect(limiter.take('ravi', start).allowed).toBe(true)
})

test('the window restarts exactly when it ends, not a millisecond before', () => {
  const limiter = createFixedWindow({ max: 1, windowMs: MINUTE })

  limiter.take('asha', start)
  expect(limiter.take('asha', later(MINUTE - 1)).allowed).toBe(false)
  expect(limiter.take('asha', later(MINUTE))).toMatchObject({ allowed: true, remaining: 0, resetSeconds: 60 })
})

test("a client's window starts at its own first request", () => {
  const limiter = createFixedWindow({ max: 1, windowMs: MINUTE })

  limiter.take('asha', start)
  limiter.take('ravi', later(30_000))

  // At 1:00, Asha's window has restarted but Ravi's has 30 seconds left.
  expect(limiter.take('asha', later(MINUTE)).allowed).toBe(true)
  expect(limiter.take('ravi', later(MINUTE))).toMatchObject({ allowed: false, resetSeconds: 30 })
})

test('resetSeconds is rounded up, never 0 while refused', () => {
  const limiter = createFixedWindow({ max: 1, windowMs: MINUTE })

  limiter.take('asha', start)
  expect(limiter.take('asha', later(MINUTE - 1))).toMatchObject({ allowed: false, resetSeconds: 1 })
})

test('the known trade-off: 2 × max can get through across a window edge', () => {
  const limiter = createFixedWindow({ max: 10, windowMs: MINUTE })

  limiter.take('asha', start) // starts Asha's window
  const atTheEnd = send(limiter, 'asha', 9, later(MINUTE - 1))
  const atTheStart = send(limiter, 'asha', 10, later(MINUTE))

  // 19 requests within 1 millisecond, almost twice the limit.
  expect(atTheEnd + atTheStart).toBe(19)
})

test('finished windows are forgotten', () => {
  const limiter = createFixedWindow({ max: 5, windowMs: MINUTE })

  for (const name of ['asha', 'ravi', 'meera']) limiter.take(name, start)
  expect(limiter.trackedClients()).toBe(3)

  // A minute later, the first request by anyone clears the three finished windows.
  limiter.take('load1', later(MINUTE))
  expect(limiter.trackedClients()).toBe(1)
})
