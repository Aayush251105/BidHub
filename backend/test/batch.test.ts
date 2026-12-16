/**
 * Tests the line of waiting bids, and saving them in batches.
 *
 * Edge cases:
 * - 500 rising bids arrive at once: all are accepted, so nobody was overtaken.
 * - Bids in one batch share a saved time: the history still shows the newest first.
 * - 120 bids arrive at once: they are saved in 3 batches of at most 50.
 * - A single bid arrives: it is answered without waiting for a full batch.
 * - One bid in a batch cannot be saved: the others still are.
 * - The line is full: the next bid is refused with a reason, not silently dropped.
 */
import { desc } from 'drizzle-orm'
import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest'
import { getAuctionView } from '../src/auctions/view.ts'
import { placeBid } from '../src/bidding/place-bid.ts'
import { db } from '../src/db/client.ts'
import { auctions, bids } from '../src/db/schema.ts'
import { addAuction, addBidders, emptyTables, newBid } from './sample-data.ts'

const AUCTION_ID = 1
const UNKNOWN_USER = 999
const ACCEPTED = { status: 'ACCEPTED' }

beforeEach(async () => {
  await emptyTables()
  await addBidders(50)
  await addAuction()
})
afterEach(() => vi.restoreAllMocks())
afterAll(() => db.$client.end())

/** Places many bids at once, each one ₹100 higher than the one before it. */
function placeRisingBids(count: number) {
  return Promise.all(
    Array.from({ length: count }, (_, index) =>
      placeBid(AUCTION_ID, newBid((index % 50) + 1, 100_000 + index * 10_000)),
    ),
  )
}

test('bids are judged in the order they arrived', async () => {
  const results = await placeRisingBids(500)

  expect(results.every((result) => result?.status === 'ACCEPTED')).toBe(true)
  const [auction] = await db.select().from(auctions)
  expect(auction).toMatchObject({ version: 500, currentBidPaise: 100_000 + 499 * 10_000 })
})

test('the history shows the newest bid first, even within a batch', async () => {
  await placeRisingBids(3)

  const view = await getAuctionView(AUCTION_ID)
  expect(view!.recentBids.map((bid) => bid.amountPaise)).toEqual([120_000, 110_000, 100_000])
})

test('120 bids are saved in 3 batches', async () => {
  const transaction = vi.spyOn(db, 'transaction')
  await placeRisingBids(120)

  expect(transaction).toHaveBeenCalledTimes(3)
})

test('a single bid does not wait for a full batch', async () => {
  expect(await placeRisingBids(1)).toEqual([ACCEPTED])
})

test('one bid that cannot be saved does not affect the others', async () => {
  const results = await Promise.allSettled([
    placeBid(AUCTION_ID, newBid(1, 100_000)),
    placeBid(AUCTION_ID, newBid(UNKNOWN_USER, 110_000)),
    placeBid(AUCTION_ID, newBid(2, 110_000)),
  ])

  expect(results).toMatchObject([
    { status: 'fulfilled', value: ACCEPTED },
    { status: 'rejected' },
    { status: 'fulfilled', value: ACCEPTED },
  ])
  const [newest] = await db.select().from(bids).orderBy(desc(bids.id))
  expect(newest).toMatchObject({ bidderId: 2, amountPaise: 110_000 })
})

test('a full line refuses the next bid', async () => {
  const placeLowBid = () => placeBid(AUCTION_ID, newBid(1, 1))
  const waiting = Array.from({ length: 10_000 }, placeLowBid)

  expect(await placeLowBid()).toMatchObject({ code: 'BID_PROCESSING_BUSY' })
  await Promise.all(waiting)
  expect(await placeLowBid()).toMatchObject({ code: 'BID_TOO_LOW' })
})
