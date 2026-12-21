/**
 * Tests the tie rule against the database: on an exact tie, the bid that reached Nginx
 * first leads, even if a failing server made it arrive at the backend later.
 * Higher bids that were already accepted are never undone.
 *
 * Edge cases:
 * - A delayed bid ties the leader and arrived earlier: it takes the lead, although this
 *   server remembers the old leader (the early check must let it through).
 * - That bid is resent, keeping its arrival time: "already leading", nothing saved.
 * - The bid that lost the lead is resent: too low, because its tie is now the later one.
 * - A tie that arrived after the leader: refused without the database.
 * - A delayed bid arrived earlier but is lower than a higher bid already accepted
 *   (₹1,200 against ₹1,201): refused, and the higher bid keeps the lead.
 */
import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest'
import { placeBid } from '../src/bidding/place-bid.ts'
import { db } from '../src/db/client.ts'
import { auctions, bids } from '../src/db/schema.ts'
import { addAuction, addBidders, emptyTables, newBid } from './sample-data.ts'

const AUCTION_ID = 1
const ASHA = 1
const RAVI = 2
const ACCEPTED = { status: 'ACCEPTED' }

// Ravi's bid reached Nginx first, but his server hung, so it reaches the backend after Asha's.
let raviArrived: Date
let ashaArrived: Date

beforeEach(async () => {
  await emptyTables()
  await addBidders(2)
  await addAuction()
  raviArrived = new Date(Date.now() - 2000)
  ashaArrived = new Date(Date.now() - 1000)
})
afterEach(() => vi.restoreAllMocks())
afterAll(() => db.$client.end())

async function readAuction() {
  const [auction] = await db.select().from(auctions).where(eq(auctions.id, AUCTION_ID))
  return auction!
}

test('a delayed bid that ties the leader and arrived earlier takes the lead', async () => {
  expect(await placeBid(AUCTION_ID, newBid(ASHA, 120_000), ashaArrived)).toEqual(ACCEPTED)

  expect(await placeBid(AUCTION_ID, newBid(RAVI, 120_000), raviArrived)).toEqual(ACCEPTED)

  const auction = await readAuction()
  expect(auction.leaderId).toBe(RAVI)
  expect(auction.currentBidPaise).toBe(120_000)
  expect(auction.leaderReceivedAt).toEqual(raviArrived)
  expect(await db.$count(bids)).toBe(2)
})

test('resending the bid that took the lead does not save it again', async () => {
  await placeBid(AUCTION_ID, newBid(ASHA, 120_000), ashaArrived)
  await placeBid(AUCTION_ID, newBid(RAVI, 120_000), raviArrived)

  const resent = await placeBid(AUCTION_ID, newBid(RAVI, 120_000), raviArrived)

  expect(resent).toMatchObject({ code: 'ALREADY_LEADING' })
  expect(await db.$count(bids)).toBe(2)
})

test('resending the bid that lost the lead is too low', async () => {
  await placeBid(AUCTION_ID, newBid(ASHA, 120_000), ashaArrived)
  await placeBid(AUCTION_ID, newBid(RAVI, 120_000), raviArrived)

  const resent = await placeBid(AUCTION_ID, newBid(ASHA, 120_000), ashaArrived)

  expect(resent).toMatchObject({ code: 'BID_TOO_LOW' })
  expect((await readAuction()).leaderId).toBe(RAVI)
})

test('a tie that arrived after the leader is refused without the database', async () => {
  await placeBid(AUCTION_ID, newBid(ASHA, 120_000), ashaArrived)
  const connect = vi.spyOn(db.$client, 'connect')

  const answer = await placeBid(AUCTION_ID, newBid(RAVI, 120_000), new Date())

  expect(answer).toMatchObject({ code: 'BID_TOO_LOW' })
  expect(connect).not.toHaveBeenCalled()
})

test('an earlier but lower bid does not undo a higher one already accepted', async () => {
  await placeBid(AUCTION_ID, newBid(ASHA, 120_100), ashaArrived)

  const answer = await placeBid(AUCTION_ID, newBid(RAVI, 120_000), raviArrived)

  expect(answer).toMatchObject({ code: 'BID_TOO_LOW' })
  const auction = await readAuction()
  expect(auction.leaderId).toBe(ASHA)
  expect(auction.currentBidPaise).toBe(120_100)
})
