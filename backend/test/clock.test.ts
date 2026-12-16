/**
 * Tests that auctions open and close on time, with the right winner.
 *
 * Edge cases:
 * - Nobody bid: the auction closes without a winner.
 * - The end time has not arrived yet: the auction stays open.
 * - Closing runs twice: the second time changes nothing.
 * - The server was off from start to end: the auction still closes.
 * - The server stopped while the last bids were being counted: the auction still closes.
 * - A bid that arrived in time is still in line when closing begins: it counts.
 * - A scheduled auction opens once its start time arrives, and not before.
 */
import { setTimeout as delay } from 'node:timers/promises'
import { afterAll, beforeEach, expect, test, vi } from 'vitest'
import { closeDueAuctions, openDueAuctions } from '../src/auctions/clock.ts'
import { placeBid } from '../src/bidding/place-bid.ts'
import { db } from '../src/db/client.ts'
import { auctions, bids } from '../src/db/schema.ts'
import { addAuction, addBidders, emptyTables, newBid } from './sample-data.ts'

const AUCTION_ID = 1
const ASHA = 1
const RAVI = 2
const HOUR = 60 * 60 * 1000

beforeEach(async () => {
  await emptyTables()
  await addBidders(2)
})
afterAll(() => db.$client.end())

const hoursFromNow = (hours: number) => new Date(Date.now() + hours * HOUR)

async function endAuctionNow() {
  await db.update(auctions).set({ endsAt: new Date() })
}

async function readAuction() {
  const [auction] = await db.select().from(auctions)
  return auction!
}

test('the highest bid wins when the time is up', async () => {
  await addAuction()
  await placeBid(AUCTION_ID, newBid(ASHA, 100_000))
  await placeBid(AUCTION_ID, newBid(RAVI, 120_000))
  await endAuctionNow()

  await closeDueAuctions()

  const auction = await readAuction()
  const [winningBid] = (await db.select().from(bids)).filter(({ id }) => id === auction.winnerBidId)
  expect(auction.status).toBe('CLOSED')
  expect(winningBid).toMatchObject({ bidderId: RAVI, amountPaise: 120_000 })
})

test('an auction without bids closes without a winner', async () => {
  await addAuction({ endsAt: new Date() })
  await closeDueAuctions()

  expect(await readAuction()).toMatchObject({ status: 'CLOSED', winnerBidId: null })
})

test('an auction stays open until its end time', async () => {
  await addAuction()
  await closeDueAuctions()

  expect(await readAuction()).toMatchObject({ status: 'OPEN' })
})

test('closing twice gives one result', async () => {
  await addAuction({ endsAt: new Date() })
  await Promise.all([closeDueAuctions(), closeDueAuctions()])
  await closeDueAuctions()

  expect(await readAuction()).toMatchObject({ status: 'CLOSED', version: 2 })
})

test('an auction that passed while the server was off still closes', async () => {
  await addAuction({ status: 'SCHEDULED', startsAt: hoursFromNow(-2), endsAt: hoursFromNow(-1) })
  await closeDueAuctions()

  expect(await readAuction()).toMatchObject({ status: 'CLOSED' })
})

test('an auction left half closed by a stopped server still closes', async () => {
  await addAuction({ status: 'FINALIZING', endsAt: new Date() })
  await closeDueAuctions()

  expect(await readAuction()).toMatchObject({ status: 'CLOSED' })
})

test('closing waits for a bid that arrived in time', async () => {
  await addAuction({ endsAt: new Date(Date.now() + 100) })
  // Slow down this bid, so that closing begins before the bid is saved.
  const originalTransaction = db.transaction.bind(db)
  vi.spyOn(db, 'transaction').mockImplementationOnce(async (work) => {
    await delay(300)
    return originalTransaction(work)
  })

  const lastBid = placeBid(AUCTION_ID, newBid(ASHA, 100_000))
  await delay(150)
  await closeDueAuctions()

  expect(await lastBid).toEqual({ status: 'ACCEPTED' })
  const auction = await readAuction()
  const [bid] = await db.select().from(bids)
  expect(auction).toMatchObject({ status: 'CLOSED', winnerBidId: bid!.id })
})

test('a scheduled auction opens at its start time, and not before', async () => {
  await addAuction({ status: 'SCHEDULED', startsAt: hoursFromNow(1), endsAt: hoursFromNow(2) })
  await openDueAuctions()
  expect(await readAuction()).toMatchObject({ status: 'SCHEDULED' })

  await db.update(auctions).set({ startsAt: new Date() })
  await openDueAuctions()
  expect(await readAuction()).toMatchObject({ status: 'OPEN' })
})
