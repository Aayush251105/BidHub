/**
 * Tests the list of auctions that the auctions page shows.
 *
 * Edge cases:
 * - There are no auctions at all.
 * - One auction of each status: SCHEDULED, OPEN, FINALIZING and CLOSED.
 * - An auction nobody has bid on has no current bid and no leader.
 * - The soonest to end comes first.
 * - Anyone may see the list, signed in or not.
 */
import { afterAll, beforeEach, expect, test } from 'vitest'
import { app } from '../src/app.ts'
import { placeBid } from '../src/bidding/place-bid.ts'
import { db } from '../src/db/client.ts'
import { addAuction, addBidders, emptyTables, newBid } from './sample-data.ts'

const ASHA = 1
const HOUR = 60 * 60 * 1000

beforeEach(async () => {
  await emptyTables()
  await addBidders(1)
})
afterAll(async () => {
  await app.close()
  await db.$client.end()
})

const fromNow = (milliseconds: number) => new Date(Date.now() + milliseconds)
const getList = () => app.inject('/api/auctions')

test('no auctions gives an empty list', async () => {
  const response = await getList()

  expect(response.statusCode).toBe(200)
  expect(response.json()).toEqual([])
})

test('each auction comes with its status, soonest to end first', async () => {
  await addAuction({ itemName: 'Scheduled', startsAt: fromNow(HOUR), endsAt: fromNow(2 * HOUR) })
  await addAuction({ itemName: 'Open' })
  await addAuction({ itemName: 'Finalizing', startsAt: fromNow(-HOUR), endsAt: fromNow(-1000) })
  await addAuction({ itemName: 'Closed', startsAt: fromNow(-2 * HOUR), endsAt: fromNow(-HOUR) })

  const list = (await getList()).json()

  expect(list.map((auction: { itemName: string; status: string }) => [auction.itemName, auction.status]))
    .toEqual([
      ['Closed', 'CLOSED'],
      ['Finalizing', 'FINALIZING'],
      ['Open', 'OPEN'],
      ['Scheduled', 'SCHEDULED'],
    ])
})

test('an auction shows its current bid and leader, or none before any bid', async () => {
  await addAuction()
  expect((await getList()).json()[0]).toMatchObject({
    id: 1,
    itemName: 'Vintage camera',
    startingPricePaise: 100_000,
    minIncrementPaise: 10_000,
    currentBidPaise: null,
    leaderName: null,
  })

  await placeBid(1, newBid(ASHA, 120_000), new Date())
  expect((await getList()).json()[0]).toMatchObject({
    currentBidPaise: 120_000,
    leaderName: 'Bidder 1',
  })
})
