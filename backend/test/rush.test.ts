/**
 * Tests many bids arriving at the same moment, using a real database.
 *
 * Edge cases:
 * - 50 people bid the same amount at once: only one may be accepted.
 * - 50 people bid different amounts at once, in a jumbled order: the price shown must
 *   be the highest accepted bid, and every accepted bid must raise it by the increment.
 * - A bid arrives in time but waits in line until after the end: it still counts.
 * - A bid starts first but is saved second: the history still shows it as the newest.
 */
import { setTimeout as delay } from 'node:timers/promises'
import { asc, sql } from 'drizzle-orm'
import { afterAll, beforeEach, expect, test, vi } from 'vitest'
import { getAuctionView } from '../src/auctions/view.ts'
import { placeBid } from '../src/bidding/place-bid.ts'
import { db } from '../src/db/client.ts'
import { auctions, bids } from '../src/db/schema.ts'
import { addAuction, addBidders, emptyTables } from './sample-data.ts'

const AUCTION_ID = 1
const bidderIds = Array.from({ length: 50 }, (_, index) => index + 1)

beforeEach(async () => {
  await emptyTables()
  await addBidders(50)
  await addAuction()
})
afterAll(() => db.$client.end())

test('when 50 people bid the same amount at once, only one is accepted', async () => {
  const results = await Promise.all(
    bidderIds.map((bidderId) => placeBid(AUCTION_ID, { bidderId, amountPaise: 100_000 })),
  )

  const accepted = results.filter((result) => result?.status === 'ACCEPTED')
  expect(accepted).toHaveLength(1)
})

test('when 50 people bid different amounts at once, the price stays true', async () => {
  await Promise.all(
    bidderIds.map((bidderId) => {
      // Mixes up the amounts, so that higher and lower bids arrive in a jumbled order.
      const step = (bidderId * 7) % 50
      return placeBid(AUCTION_ID, { bidderId, amountPaise: 100_000 + step * 10_000 })
    }),
  )

  const [auction] = await db.select().from(auctions)
  const history = await db.select().from(bids).orderBy(asc(bids.id))
  const amounts = history.map((bid) => bid.amountPaise)

  // The auction shows the highest bid, and that bid's owner is the leader.
  expect(auction!.currentBidPaise).toBe(Math.max(...amounts))
  expect(auction!.leaderId).toBe(history.at(-1)!.bidderId)
  // Every accepted bid raised the price by at least the increment.
  for (let i = 1; i < amounts.length; i++) {
    expect(amounts[i]! - amounts[i - 1]!).toBeGreaterThanOrEqual(10_000)
  }
})

test('a bid that arrived in time still counts if it waited past the end', async () => {
  const endsAt = new Date(Date.now() + 200)
  await db.update(auctions).set({ endsAt })

  // Hold the lock ourselves, so the bid has to wait until the auction is over.
  const waitingBid = await db.transaction(async (tx) => {
    await tx.select().from(auctions).for('update')
    const result = placeBid(AUCTION_ID, { bidderId: 1, amountPaise: 100_000 })
    await delay(300)
    return { result }
  })

  expect(await waitingBid.result).toEqual({ status: 'ACCEPTED' })
})

test('the history follows the order in which bids were accepted', async () => {
  // Start this bid's transaction, then hold it back until another bid has been saved.
  const originalTransaction = db.transaction.bind(db)
  vi.spyOn(db, 'transaction').mockImplementationOnce((work) =>
    originalTransaction(async (tx) => {
      await tx.execute(sql`select 1`)
      await delay(200)
      return work(tx)
    }),
  )
  const slowBid = placeBid(AUCTION_ID, { bidderId: 1, amountPaise: 120_000 })
  await delay(100)
  await placeBid(AUCTION_ID, { bidderId: 2, amountPaise: 100_000 })
  await slowBid

  const view = await getAuctionView(AUCTION_ID)
  expect(view!.recentBids.map((bid) => bid.amountPaise)).toEqual([120_000, 100_000])
})
