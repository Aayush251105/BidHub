/**
 * Tests the early check: each server remembers the newest copy of an auction it has read,
 * and refuses bids that are clearly too low or too late without going to the database.
 *
 * Edge cases:
 * - A server that has never read the auction sends the first bid to the database.
 * - A bid below the remembered minimum is refused without taking a database connection.
 * - A bid after the end is refused without taking a database connection.
 * - A bid that became too low while waiting for a connection is refused before BEGIN,
 *   and the connection goes straight back to the pool.
 * - A resent copy of the leading bid is told "already leading", as the database would say.
 * - Another server raised the price, so this server's copy is behind: a bid between the old
 *   and the real minimum still goes to the database, which refuses it there.
 * - A copy that is behind never refuses a bid that is high enough.
 * - The leader is not refused early just for leading, because the leader can change.
 * - An older copy read late never replaces a newer one.
 */
import type { PoolClient } from 'pg'
import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest'
import { lastSeenAuction, rememberAuction } from '../src/bidding/last-seen.ts'
import { placeBid } from '../src/bidding/place-bid.ts'
import { db } from '../src/db/client.ts'
import { auctions, bids } from '../src/db/schema.ts'
import { addAuction, addBidders, emptyTables, newBid } from './sample-data.ts'

const AUCTION_ID = 1
const ASHA = 1
const RAVI = 2
const MEERA = 3
const ACCEPTED = { status: 'ACCEPTED' }

beforeEach(async () => {
  await emptyTables()
  await addBidders(3)
  await addAuction()
})
afterEach(() => vi.restoreAllMocks())
afterAll(() => db.$client.end())

/** Changes the price behind this server's back, as a bid on another server would. */
async function raisePriceElsewhere(amountPaise: number, leaderId: number) {
  await db.update(auctions).set({ currentBidPaise: amountPaise, leaderId, version: 1 })
}

test('the first bid goes to the database', async () => {
  expect(lastSeenAuction(AUCTION_ID)).toBeUndefined()
  expect(await placeBid(AUCTION_ID, newBid(ASHA, 100_000))).toEqual(ACCEPTED)
  expect(lastSeenAuction(AUCTION_ID)).toBeDefined()
})

test('a bid below the remembered minimum is refused without the database', async () => {
  await placeBid(AUCTION_ID, newBid(ASHA, 150_000))
  const connect = vi.spyOn(db.$client, 'connect')

  const answer = await placeBid(AUCTION_ID, newBid(RAVI, 100_000))

  expect(answer).toMatchObject({ code: 'BID_TOO_LOW' })
  expect(connect).not.toHaveBeenCalled()
})

test('a bid after the end is refused without the database', async () => {
  await placeBid(AUCTION_ID, newBid(ASHA, 100_000))
  vi.useFakeTimers({ now: Date.now() + 2 * 60_000, toFake: ['Date'] })
  const connect = vi.spyOn(db.$client, 'connect')

  const answer = await placeBid(AUCTION_ID, newBid(RAVI, 500_000))
  vi.useRealTimers()

  expect(answer).toMatchObject({ code: 'AUCTION_ENDED' })
  expect(connect).not.toHaveBeenCalled()
})

test('a copy that is behind sends doubtful bids to the database, which refuses them', async () => {
  await placeBid(AUCTION_ID, newBid(ASHA, 100_000)) // remembered minimum: ₹1,100
  await raisePriceElsewhere(200_000, MEERA) // real minimum: ₹2,100

  const answer = await placeBid(AUCTION_ID, newBid(RAVI, 150_000))

  expect(answer).toMatchObject({ code: 'BID_TOO_LOW', message: expect.stringContaining('2,100') })
  expect(await db.$count(bids)).toBe(1)
})

test('a copy that is behind never refuses a bid that is high enough', async () => {
  await placeBid(AUCTION_ID, newBid(ASHA, 100_000))
  await raisePriceElsewhere(200_000, MEERA)

  expect(await placeBid(AUCTION_ID, newBid(RAVI, 210_000))).toEqual(ACCEPTED)
})

test('a bid that became too low while waiting for a connection is refused before BEGIN', async () => {
  await placeBid(AUCTION_ID, newBid(ASHA, 100_000)) // remembered minimum: ₹1,100
  const [auction] = await db.select().from(auctions)
  let queries = 0
  let releases = 0

  // While Ravi's bid waits for a connection, another bid is accepted and remembered.
  const originalConnect = db.$client.connect.bind(db.$client)
  vi.spyOn(db.$client, 'connect').mockImplementationOnce(async () => {
    const client: PoolClient = await originalConnect()
    rememberAuction({ ...auction!, currentBidPaise: 200_000, leaderId: MEERA, version: 2 })
    vi.spyOn(client, 'query').mockImplementation((() => queries++) as never)
    const release = client.release.bind(client)
    client.release = (error) => {
      releases++
      vi.mocked(client.query).mockRestore()
      release(error)
    }
    return client
  })

  const answer = await placeBid(AUCTION_ID, newBid(RAVI, 150_000))

  expect(answer).toMatchObject({ code: 'BID_TOO_LOW', message: expect.stringContaining('2,100') })
  expect(queries).toBe(0)
  expect(releases).toBe(1)
})

test('a resent copy of the leading bid is told "already leading"', async () => {
  const bid = newBid(ASHA, 100_000)
  await placeBid(AUCTION_ID, bid)
  const connect = vi.spyOn(db.$client, 'connect')

  expect(await placeBid(AUCTION_ID, bid)).toMatchObject({ code: 'ALREADY_LEADING' })
  expect(connect).not.toHaveBeenCalled()
})

test('the leader is not refused early just for leading', async () => {
  await placeBid(AUCTION_ID, newBid(ASHA, 100_000))

  // Above the minimum, so only the database can tell that Asha already leads.
  expect(await placeBid(AUCTION_ID, newBid(ASHA, 120_000))).toMatchObject({
    code: 'ALREADY_LEADING',
  })
})

test('an older copy read late never replaces a newer one', async () => {
  const [auction] = await db.select().from(auctions)
  const newer = { ...auction!, currentBidPaise: 200_000, version: 2 }

  rememberAuction(newer)
  rememberAuction(auction!)

  expect(lastSeenAuction(AUCTION_ID)).toEqual(newer)
})
