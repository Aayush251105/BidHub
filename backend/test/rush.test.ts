/**
 * Tests many bids arriving at the same moment, using a real database.
 *
 * Edge cases:
 * - 50 people bid the same amount at once: only one may be accepted.
 * - 50 people bid different amounts at once, in a jumbled order: the price shown must
 *   be the highest accepted bid, and every accepted bid must raise it by the increment.
 * - A bid arrives in time but waits for the lock until after the end: it still counts.
 */
import { setTimeout as delay } from 'node:timers/promises'
import { asc, sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { placeBid } from '../src/bidding/place-bid.ts'
import { db } from '../src/db/client.ts'
import { auctions, bids } from '../src/db/schema.ts'
import { addAuction, addBidders, emptyTables, newBid } from './sample-data.ts'

const AUCTION_ID = 1
const bidderIds = Array.from({ length: 50 }, (_, index) => index + 1)

// Open all 10 database connections first. Otherwise the first bids run one after
// another while connections are still opening, which can hide a race.
beforeAll(async () => {
  await Promise.all(Array.from({ length: 10 }, () => db.execute(sql`select pg_sleep(0.05)`)))
})
beforeEach(async () => {
  await emptyTables()
  await addBidders(50)
  await addAuction()
})
afterAll(() => db.$client.end())

test('when 50 people bid the same amount at once, only one is accepted', async () => {
  const results = await Promise.all(
    bidderIds.map((bidderId) => placeBid(AUCTION_ID, newBid(bidderId, 100_000))),
  )

  const accepted = results.filter((result) => result?.status === 'ACCEPTED')
  expect(accepted).toHaveLength(1)
})

test('when 50 people bid different amounts at once, the price stays true', async () => {
  await Promise.all(
    bidderIds.map((bidderId) => {
      // Mixes up the amounts, so that higher and lower bids arrive in a jumbled order.
      const step = (bidderId * 7) % 50
      return placeBid(AUCTION_ID, newBid(bidderId, 100_000 + step * 10_000))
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
    const result = placeBid(AUCTION_ID, newBid(1, 100_000))
    await delay(300)
    return { result }
  })

  expect(await waitingBid.result).toEqual({ status: 'ACCEPTED' })
})
