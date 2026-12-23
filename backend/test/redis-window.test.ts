/**
 * Tests the fixed window counted in Redis. Needs Redis running (docker compose up -d).
 * It uses Redis database 15, which only tests use, and empties it before each test.
 *
 * Edge cases:
 * - Allows `max` requests, then refuses, with remaining counting down to 0.
 * - Refused requests are counted but never make the window longer, and remaining stays 0.
 * - resetSeconds is rounded up, and never 0 for a refused client.
 * - Each client has their own count.
 * - When the window ends, Redis forgets the count and the client starts afresh.
 * - Two backends sharing one Redis share one count: the limit is in total, not per backend.
 * - Many requests at the same moment: exactly `max` are allowed, as the check and the
 *   count happen in one step inside Redis.
 */
import { Redis } from 'ioredis'
import { afterAll, beforeEach, expect, test } from 'vitest'
import { createRedisWindow } from '../src/rate-limit/redis-window.ts'

const redis = new Redis('redis://localhost:6379/15')

beforeEach(() => redis.flushdb())
afterAll(() => redis.quit())

test('allows max requests, then refuses', async () => {
  const limiter = createRedisWindow({ redis, max: 3, windowMs: 60_000 })

  expect((await limiter.take('user:1')).remaining).toBe(2)
  expect((await limiter.take('user:1')).remaining).toBe(1)
  expect((await limiter.take('user:1')).remaining).toBe(0)
  expect(await limiter.take('user:1')).toEqual({
    allowed: false,
    limit: 3,
    remaining: 0,
    resetSeconds: 60,
  })
})

test('refused requests never make the window longer', async () => {
  const limiter = createRedisWindow({ redis, max: 1, windowMs: 300 })
  await limiter.take('user:1')
  for (let i = 0; i < 5; i++) {
    expect(await limiter.take('user:1')).toMatchObject({ allowed: false, remaining: 0 })
  }

  // Allowed again when the first request's window ends, despite the refused ones.
  await new Promise((resolve) => setTimeout(resolve, 350))
  expect((await limiter.take('user:1')).allowed).toBe(true)
})

test('resetSeconds is rounded up, never 0 for a refused client', async () => {
  const limiter = createRedisWindow({ redis, max: 1, windowMs: 1500 })
  expect((await limiter.take('user:1')).resetSeconds).toBe(2)

  await new Promise((resolve) => setTimeout(resolve, 1100))
  const refused = await limiter.take('user:1')
  expect(refused.allowed).toBe(false)
  expect(refused.resetSeconds).toBe(1)
})

test('each client has their own count', async () => {
  const limiter = createRedisWindow({ redis, max: 1, windowMs: 60_000 })
  await limiter.take('user:1')

  expect((await limiter.take('user:1')).allowed).toBe(false)
  expect((await limiter.take('user:2')).allowed).toBe(true)
})

test('when the window ends, the client starts afresh', async () => {
  const limiter = createRedisWindow({ redis, max: 1, windowMs: 200 })
  await limiter.take('user:1')
  expect((await limiter.take('user:1')).allowed).toBe(false)

  await new Promise((resolve) => setTimeout(resolve, 250))
  expect(await limiter.take('user:1')).toMatchObject({ allowed: true, remaining: 0 })
})

test('two backends sharing one Redis share one count', async () => {
  const backend1 = createRedisWindow({ redis, max: 2, windowMs: 60_000 })
  const backend2 = createRedisWindow({ redis, max: 2, windowMs: 60_000 })

  expect((await backend1.take('user:1')).allowed).toBe(true)
  expect((await backend2.take('user:1')).allowed).toBe(true)
  // In memory, each backend would allow 2 of its own.
  expect((await backend1.take('user:1')).allowed).toBe(false)
  expect((await backend2.take('user:1')).allowed).toBe(false)
})

test('many requests at the same moment: exactly max are allowed', async () => {
  const limiter = createRedisWindow({ redis, max: 10, windowMs: 60_000 })

  const results = await Promise.all(Array.from({ length: 50 }, () => limiter.take('user:1')))

  expect(results.filter((result) => result.allowed)).toHaveLength(10)
})
