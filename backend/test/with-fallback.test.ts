/**
 * Tests the fallback from the shared counter (Redis) to memory, with fake limiters,
 * so no Redis is needed and it can be "broken" at will.
 *
 * Edge cases:
 * - Primary works: its answer is used and backup is never touched.
 * - Primary fails: backup answers instead, so the request is still limited, not refused.
 * - While primary stays down, backup keeps its own count across requests.
 * - Many failures in a row log one warning, not one per request.
 * - When primary works again it is used again, with one "back" message.
 * - Going down a second time logs a second warning.
 */
import { beforeEach, expect, test } from 'vitest'
import { createFixedWindow } from '../src/rate-limit/fixed-window.ts'
import type { LimitResult } from '../src/rate-limit/limiter.ts'
import { withFallback } from '../src/rate-limit/with-fallback.ts'

const FROM_PRIMARY: LimitResult = { allowed: true, limit: 99, remaining: 98, resetSeconds: 5 }

let primaryDown: boolean
let warnings: string[]
let infos: string[]
let backup: ReturnType<typeof createFixedWindow>
let limiter: ReturnType<typeof withFallback>

beforeEach(() => {
  primaryDown = false
  warnings = []
  infos = []
  const primary = {
    take: async () => {
      if (primaryDown) throw new Error('Connection is closed.')
      return FROM_PRIMARY
    },
  }
  backup = createFixedWindow({ max: 2, windowMs: 60_000 })
  const log = { warn: (message: string) => warnings.push(message), info: (message: string) => infos.push(message) }
  limiter = withFallback(primary, backup, log)
})

test('primary works: its answer is used, backup is not touched', async () => {
  expect(await limiter.take('user:1')).toEqual(FROM_PRIMARY)
  expect(backup.trackedClients()).toBe(0)
  expect(warnings).toEqual([])
})

test('primary fails: backup answers and keeps its own count', async () => {
  primaryDown = true

  expect(await limiter.take('user:1')).toMatchObject({ allowed: true, limit: 2, remaining: 1 })
  expect(await limiter.take('user:1')).toMatchObject({ allowed: true, remaining: 0 })
  expect(await limiter.take('user:1')).toMatchObject({ allowed: false })
})

test('many failures in a row log one warning', async () => {
  primaryDown = true
  for (let i = 0; i < 5; i++) await limiter.take('user:1')

  expect(warnings).toEqual([
    'Rate limit: shared counter failed (Connection is closed.), counting in memory',
  ])
})

test('when primary is back it is used again, with one message', async () => {
  primaryDown = true
  await limiter.take('user:1')
  primaryDown = false

  expect(await limiter.take('user:1')).toEqual(FROM_PRIMARY)
  await limiter.take('user:1')
  expect(infos).toEqual(['Rate limit: shared counter is back, using it again'])
})

test('going down a second time warns again', async () => {
  primaryDown = true
  await limiter.take('user:1')
  primaryDown = false
  await limiter.take('user:1')
  primaryDown = true
  await limiter.take('user:1')

  expect(warnings).toHaveLength(2)
})
