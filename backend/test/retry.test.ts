/**
 * Tests that a bid sent again, or a failing database, never places a bid twice.
 * There is no idempotency key: the bid rules alone stop a second copy from counting.
 *
 * Edge cases:
 * - The same bid is sent twice at the same moment: one is accepted, the other is refused
 *   because its bidder is already leading.
 * - An accepted bid is sent again after someone else has outbid it: refused as too low,
 *   because outbidding it raised the minimum above it.
 * - Saving fails: nothing is saved, and sending the same bid again works.
 * - A bid is saved but the database's reply is lost: sending it again is refused,
 *   and only one bid is saved.
 */
import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest'
import { placeBid } from '../src/bidding/place-bid.ts'
import { db } from '../src/db/client.ts'
import { bids } from '../src/db/schema.ts'
import { addAuction, addBidders, emptyTables, newBid } from './sample-data.ts'

const AUCTION_ID = 1
const ASHA = 1
const RAVI = 2
const ACCEPTED = { status: 'ACCEPTED' }

beforeEach(async () => {
  await emptyTables()
  await addBidders(2)
  await addAuction()
})
afterEach(() => vi.restoreAllMocks())
afterAll(() => db.$client.end())

test('the same bid sent twice at once is placed once', async () => {
  const bid = newBid(ASHA, 100_000)
  const answers = await Promise.all([placeBid(AUCTION_ID, bid), placeBid(AUCTION_ID, bid)])

  expect(answers).toContainEqual(ACCEPTED)
  expect(answers).toContainEqual(expect.objectContaining({ code: 'ALREADY_LEADING' }))
  expect(await db.$count(bids)).toBe(1)
})

test('a bid sent again after being outbid is refused, not placed again', async () => {
  const bid = newBid(ASHA, 100_000)
  await placeBid(AUCTION_ID, bid)
  await placeBid(AUCTION_ID, newBid(RAVI, 110_000))

  expect(await placeBid(AUCTION_ID, bid)).toMatchObject({ code: 'BID_TOO_LOW' })
  expect(await db.$count(bids)).toBe(2)
})

test('a failed save keeps nothing, and the bid can be sent again', async () => {
  const bid = newBid(ASHA, 100_000)
  vi.spyOn(db.$client, 'connect').mockImplementationOnce(async () => {
    throw new Error('Database is down')
  })

  await expect(placeBid(AUCTION_ID, bid)).rejects.toThrow('Database is down')
  expect(await db.$count(bids)).toBe(0)
  expect(await placeBid(AUCTION_ID, bid)).toEqual(ACCEPTED)
})

test('a saved bid whose reply was lost is not placed again when sent again', async () => {
  const bid = newBid(ASHA, 100_000)
  // The COMMIT reaches the database, but its reply is lost on the way back.
  const originalConnect = db.$client.connect.bind(db.$client)
  vi.spyOn(db.$client, 'connect').mockImplementationOnce(async () => {
    const client = await originalConnect()
    const originalQuery = client.query.bind(client) as (...args: unknown[]) => Promise<unknown>
    client.query = (async (...args: unknown[]) => {
      const answer = await originalQuery(...args)
      if ((args[0] as { text?: string }).text === 'commit') {
        throw new Error('Connection lost after saving')
      }
      return answer
    }) as typeof client.query
    return client
  })

  // Drizzle reports it as a failed COMMIT.
  await expect(placeBid(AUCTION_ID, bid)).rejects.toThrow('Failed query: commit')
  expect(await placeBid(AUCTION_ID, bid)).toMatchObject({ code: 'ALREADY_LEADING' })
  expect(await db.$count(bids)).toBe(1)
})
