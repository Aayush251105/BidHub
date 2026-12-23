/**
 * Tests the in-app bid limit through the real app, with no Nginx: each signed-in user may
 * place 10 bids per 10 seconds (the defaults), and the settings come from .env.
 *
 * Edge cases:
 * - Settings: missing values use the defaults (10 bids per 10 seconds).
 * - Settings: values from .env are used, and the window is turned into milliseconds.
 * - Settings: 0, a negative number, a fraction or text stop the server from starting.
 * - Settings: without REDIS_URL, Redis is off; an empty or non-URL value stops the server.
 * - The 11th bid in the window gets 429, is never judged, and the price does not change.
 * - Refused bids by the rules (already leading) still count: the limit is on requests.
 * - One user over the limit does not affect another user.
 * - Requests with a broken body still count, because the limit runs before the body is read.
 * - Without a cookie: 401 every time, never 429, as the limit only counts signed-in users.
 */
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { app } from '../src/app.ts'
import { db } from '../src/db/client.ts'
import { bidLimitFromEnv, redisUrlFromEnv } from '../src/rate-limit/config.ts'
import { addAuction, addBidders, emptyTables } from './sample-data.ts'

const LIMIT = 10

// The app's limiter lasts for this whole file, so each test uses bidders of its own.
beforeAll(() => app.ready())
beforeEach(async () => {
  await emptyTables()
  await addBidders(6)
  await addAuction()
})
afterAll(async () => {
  await app.close()
  await db.$client.end()
})

function bid(bidderId: number | null, payload: unknown = { amountPaise: 100_000 }) {
  return app.inject({
    method: 'POST',
    url: '/api/auctions/1/bids',
    payload: payload as object,
    cookies: bidderId === null ? {} : { bidhub_session: app.signCookie(String(bidderId)) },
  })
}

async function price() {
  return (await app.inject({ method: 'GET', url: '/api/auctions/1' })).json().currentBidPaise
}

test('missing settings use the defaults', () => {
  expect(bidLimitFromEnv({})).toEqual({ max: 10, windowMs: 10_000 })
})

test('settings come from .env', () => {
  expect(bidLimitFromEnv({ BID_RATE_LIMIT: '3', BID_RATE_WINDOW_SECONDS: '60' })).toEqual({
    max: 3,
    windowMs: 60_000,
  })
})

test('a bad setting stops the server from starting', () => {
  for (const value of ['0', '-5', '1.5', 'lots']) {
    expect(() => bidLimitFromEnv({ BID_RATE_LIMIT: value })).toThrow()
  }
})

test('Redis is optional: without REDIS_URL, counts stay in memory', () => {
  expect(redisUrlFromEnv({})).toBeUndefined()
  expect(redisUrlFromEnv({ REDIS_URL: 'redis://localhost:6379' })).toBe('redis://localhost:6379')
})

test('a REDIS_URL that is not a URL stops the server from starting', () => {
  for (const value of ['', 'localhost']) {
    expect(() => redisUrlFromEnv({ REDIS_URL: value })).toThrow()
  }
})

test('the 11th bid in the window gets 429 and is never judged', async () => {
  // Bidder 1 leads after the first; the other 9 are refused as "already leading", but count.
  for (let i = 0; i < LIMIT; i++) expect((await bid(1)).statusCode).toBe(200)

  const response = await bid(1, { amountPaise: 500_000 })
  expect(response.statusCode).toBe(429)
  expect(response.json().code).toBe('RATE_LIMITED')
  expect(response.headers['retry-after']).toBeDefined()
  expect(response.headers['ratelimit-remaining']).toBe('0')
  // Had it been judged, ₹5,000 would now be the price.
  expect(await price()).toBe(100_000)
})

test('one user over the limit does not affect another', async () => {
  for (let i = 0; i < LIMIT + 1; i++) await bid(2)

  const response = await bid(3, { amountPaise: 110_000 })
  expect(response.statusCode).toBe(200)
  expect(response.json().status).toBe('ACCEPTED')
  expect(response.headers['ratelimit-remaining']).toBe(String(LIMIT - 1))
})

test('requests with a broken body still count', async () => {
  for (let i = 0; i < LIMIT; i++) expect((await bid(4, { amountPaise: 'lots' })).statusCode).toBe(400)

  expect((await bid(4)).statusCode).toBe(429)
})

test('without a cookie: 401 every time, never 429', async () => {
  for (let i = 0; i < LIMIT + 5; i++) expect((await bid(null)).statusCode).toBe(401)
})
