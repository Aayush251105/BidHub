/**
 * Tests that sending a bid twice, or a failing database, never gives a wrong answer.
 *
 * Edge cases:
 * - The same bid is sent twice at the same moment: it is placed once.
 * - An accepted bid is sent again after someone else has outbid it: still "accepted".
 * - A rejected bid is sent again: the same reason, even though the minimum has changed.
 * - A bid is sent again after the auction has closed: the original answer.
 * - The same key is used for a different amount, or in a different auction: refused.
 * - Two people happen to use the same key: both bids count.
 * - Saving fails: nothing is saved, and sending the same bid again works.
 * - A bid is saved but the database's reply is lost: sending it again says "accepted".
 */
import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest'
import { placeBid } from '../src/bidding/place-bid.ts'
import { db } from '../src/db/client.ts'
import { auctions, bids } from '../src/db/schema.ts'
import { addAuction, addBidders, emptyTables, newBid } from './sample-data.ts'

const CAMERA = 1
const GUITAR = 2
const ASHA = 1
const RAVI = 2
const ACCEPTED = { status: 'ACCEPTED' }
const HOUR = 60 * 60 * 1000

beforeEach(async () => {
  await emptyTables()
  await addBidders(2)
  await addAuction({ itemName: 'Camera' })
  await addAuction({ itemName: 'Guitar' })
})
afterEach(() => vi.restoreAllMocks())
afterAll(() => db.$client.end())

test('the same bid sent twice at once is placed once', async () => {
  const bid = newBid(ASHA, 100_000)
  const answers = await Promise.all([placeBid(CAMERA, bid), placeBid(CAMERA, bid)])

  expect(answers).toEqual([ACCEPTED, ACCEPTED])
  expect(await db.$count(bids)).toBe(1)
})

test('an accepted bid keeps its answer after being outbid', async () => {
  const bid = newBid(ASHA, 100_000)
  await placeBid(CAMERA, bid)
  await placeBid(CAMERA, newBid(RAVI, 120_000))

  expect(await placeBid(CAMERA, bid)).toEqual(ACCEPTED)
  const [camera] = await db.select().from(auctions).orderBy(auctions.id)
  expect(camera).toMatchObject({ currentBidPaise: 120_000, leaderId: RAVI })
})

test('a rejected bid keeps its original reason', async () => {
  await placeBid(CAMERA, newBid(ASHA, 100_000))
  const tooLow = newBid(RAVI, 105_000)
  const answer = await placeBid(CAMERA, tooLow)
  await placeBid(CAMERA, newBid(RAVI, 150_000))

  expect(answer).toMatchObject({ message: 'The minimum next bid is ₹1,100.' })
  expect(await placeBid(CAMERA, tooLow)).toEqual(answer)
})

test('a bid keeps its answer after the auction has closed', async () => {
  const bid = newBid(ASHA, 100_000)
  await placeBid(CAMERA, bid)
  await db.update(auctions).set({ endsAt: new Date(Date.now() - HOUR) })

  expect(await placeBid(CAMERA, bid)).toEqual(ACCEPTED)
})

test('a key cannot be used again for a different bid', async () => {
  const bid = newBid(ASHA, 100_000)
  await placeBid(CAMERA, bid)

  const conflict = { code: 'IDEMPOTENCY_CONFLICT' }
  expect(await placeBid(CAMERA, { ...bid, amountPaise: 200_000 })).toMatchObject(conflict)
  expect(await placeBid(GUITAR, bid)).toMatchObject(conflict)
})

test('two people can use the same key', async () => {
  const bid = newBid(ASHA, 100_000)

  expect(await placeBid(CAMERA, bid)).toEqual(ACCEPTED)
  expect(await placeBid(CAMERA, { ...bid, bidderId: RAVI, amountPaise: 110_000 })).toEqual(ACCEPTED)
})

test('a failed save keeps nothing, and the bid can be sent again', async () => {
  const bid = newBid(ASHA, 100_000)
  vi.spyOn(db, 'transaction').mockRejectedValueOnce(new Error('Database is down'))

  await expect(placeBid(CAMERA, bid)).rejects.toThrow('Database is down')
  expect(await db.$count(bids)).toBe(0)
  expect(await placeBid(CAMERA, bid)).toEqual(ACCEPTED)
})

test('a saved bid whose reply was lost is accepted when sent again', async () => {
  const bid = newBid(ASHA, 100_000)
  const originalTransaction = db.transaction.bind(db)
  vi.spyOn(db, 'transaction').mockImplementationOnce(async (work) => {
    await originalTransaction(work)
    throw new Error('Connection lost after saving')
  })

  await expect(placeBid(CAMERA, bid)).rejects.toThrow('Connection lost after saving')
  expect(await placeBid(CAMERA, bid)).toEqual(ACCEPTED)
  expect(await db.$count(bids)).toBe(1)
})
