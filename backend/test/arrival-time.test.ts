/**
 * Tests that a bid is judged by when it reached Nginx, using the X-Received-At header,
 * so a copy resent after a backend hung is not treated as late.
 *
 * Edge cases:
 * - No header (a test or tool talking to a backend directly): the bid arrived now.
 * - A header that is not a number: ignored.
 * - A normal header, with milliseconds: used exactly.
 * - A header in the future: ignored, as no bid can arrive later than now.
 * - A header older than 30 seconds, more than Nginx could ever take: ignored.
 * - The auction ended a moment ago, but the bid reached Nginx before the end: it counts.
 * - The same late bid without the header: refused, because it arrived after the end.
 */
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { app } from '../src/app.ts'
import { arrivalTime } from '../src/bidding/arrival-time.ts'
import { db } from '../src/db/client.ts'
import { addAuction, addBidders, emptyTables } from './sample-data.ts'

const now = new Date('2026-12-19T12:00:00.000Z')
const secondsAgo = (seconds: number) => String(now.getTime() / 1000 - seconds)

beforeAll(() => app.ready()) // to sign cookies
beforeEach(async () => {
  await emptyTables()
  await addBidders(1)
})
afterAll(async () => {
  await app.close()
  await db.$client.end()
})

test('without a header, the bid arrived now', () => {
  expect(arrivalTime(undefined, now)).toEqual(now)
})

test('a header that is not a number is ignored', () => {
  expect(arrivalTime('soon', now)).toEqual(now)
  expect(arrivalTime('', now)).toEqual(now)
})

test('a normal header is used to the millisecond', () => {
  expect(arrivalTime(secondsAgo(4.25), now)).toEqual(new Date(now.getTime() - 4250))
})

test('a header in the future is ignored', () => {
  expect(arrivalTime(secondsAgo(-2), now)).toEqual(now)
})

test('a header older than 30 seconds is ignored', () => {
  expect(arrivalTime(secondsAgo(31), now)).toEqual(now)
})

function lateBid(headers: Record<string, string>) {
  return app.inject({
    method: 'POST',
    url: '/api/auctions/1/bids',
    payload: { amountPaise: 100_000 },
    cookies: { bidhub_session: app.signCookie('1') },
    headers,
  })
}

test('a bid that reached Nginx before the end counts, even if it is judged after', async () => {
  await addAuction({ endsAt: new Date(Date.now() - 1000) })
  const reachedNginx = String((Date.now() - 2000) / 1000)

  const response = await lateBid({ 'x-received-at': reachedNginx })

  expect(response.json()).toEqual({ status: 'ACCEPTED' })
})

test('the same late bid without the header is refused', async () => {
  await addAuction({ endsAt: new Date(Date.now() - 1000) })

  const response = await lateBid({})

  expect(response.json()).toMatchObject({ code: 'AUCTION_ENDED' })
})
