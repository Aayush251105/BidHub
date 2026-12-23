/**
 * Tests the rate-limit middleware on a tiny app of its own, so only the middleware is
 * being checked: requests go straight into the app, with no network and no Nginx.
 *
 * Edge cases:
 * - An allowed request reaches the route, with RateLimit-Limit, -Remaining and -Reset headers.
 * - Over the limit: 429 with a JSON message and Retry-After, and the route never runs.
 * - Each signed-in user has their own allowance.
 * - No cookie: not counted, no headers, the route decides (in the real app, 401).
 * - A forged cookie: treated like no cookie, so it cannot use up a real user's allowance.
 * - A limiter that answers later (as Redis will) is waited for before the route runs.
 */
import cookie from '@fastify/cookie'
import Fastify, { type FastifyInstance } from 'fastify'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { createFixedWindow } from '../src/rate-limit/fixed-window.ts'
import type { LimitResult } from '../src/rate-limit/limiter.ts'
import { bySignedInUser } from '../src/rate-limit/keys.ts'
import { rateLimit } from '../src/rate-limit/middleware.ts'

let app: FastifyInstance
let routeRuns: number

// A fresh app each time, so every test starts with empty counts.
beforeEach(async () => {
  routeRuns = 0
  app = Fastify()
  app.register(cookie, { secret: process.env.SESSION_SECRET! })

  const twoPerMinute = rateLimit(createFixedWindow({ max: 2, windowMs: 60_000 }), bySignedInUser)
  app.get('/limited', { onRequest: twoPerMinute }, () => {
    routeRuns++
    return { ok: true }
  })
  await app.ready()
})
afterEach(() => app.close())

/** A request with the session cookie the real sign-in would give user `userId`. */
function requestAs(userId: number | null) {
  const headers = userId === null ? {} : { cookie: `bidhub_session=${app.signCookie(String(userId))}` }
  return app.inject({ method: 'GET', url: '/limited', headers })
}

test('an allowed request reaches the route and says where the client stands', async () => {
  const response = await requestAs(1)

  expect(response.statusCode).toBe(200)
  expect(routeRuns).toBe(1)
  expect(response.headers['ratelimit-limit']).toBe('2')
  expect(response.headers['ratelimit-remaining']).toBe('1')
  expect(response.headers['ratelimit-reset']).toBe('60')
})

test('over the limit: 429 with Retry-After, and the route never runs', async () => {
  await requestAs(1)
  await requestAs(1)
  const response = await requestAs(1)

  expect(response.statusCode).toBe(429)
  expect(response.headers['retry-after']).toBe('60')
  expect(response.headers['ratelimit-remaining']).toBe('0')
  expect(response.json()).toEqual({
    code: 'RATE_LIMITED',
    message: 'Too many requests. Please try again in 60 seconds.',
  })
  expect(routeRuns).toBe(2)
})

test('each signed-in user has their own allowance', async () => {
  await requestAs(1)
  await requestAs(1)

  expect((await requestAs(1)).statusCode).toBe(429)
  expect((await requestAs(2)).statusCode).toBe(200)
})

test('without a cookie the request is not counted', async () => {
  for (let i = 0; i < 5; i++) {
    const response = await requestAs(null)
    expect(response.statusCode).toBe(200)
    expect(response.headers['ratelimit-limit']).toBeUndefined()
  }
})

test("a forged cookie cannot use up a real user's allowance", async () => {
  const forged = { cookie: 'bidhub_session=1.not-a-real-signature' }
  for (let i = 0; i < 5; i++) await app.inject({ method: 'GET', url: '/limited', headers: forged })

  // User 1 still has their full allowance.
  expect((await requestAs(1)).headers['ratelimit-remaining']).toBe('1')
})

test('a limiter that answers later, like Redis, is waited for', async () => {
  // Answers after 10 ms, refusing everyone, so a 200 would mean it was not waited for.
  const refusesLater = {
    take: () =>
      new Promise<LimitResult>((resolve) =>
        setTimeout(() => resolve({ allowed: false, limit: 2, remaining: 0, resetSeconds: 30 }), 10),
      ),
  }
  const slowApp = Fastify()
  slowApp.register(cookie, { secret: process.env.SESSION_SECRET! })
  slowApp.get('/slow', { onRequest: rateLimit(refusesLater, bySignedInUser) }, () => ({ ok: true }))
  await slowApp.ready()

  const response = await slowApp.inject({
    method: 'GET',
    url: '/slow',
    headers: { cookie: `bidhub_session=${slowApp.signCookie('1')}` },
  })

  expect(response.statusCode).toBe(429)
  expect(response.headers['retry-after']).toBe('30')
  await slowApp.close()
})
