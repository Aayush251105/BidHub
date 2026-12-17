/**
 * Tests the status and the winner that the page is sent, now that no clock closes auctions.
 *
 * Edge cases:
 * - An auction that has not started yet shows as SCHEDULED, and takes no bids.
 * - Time is up, but the result is not announced for two seconds (FINALIZING).
 * - After that it is CLOSED, and whoever leads has won.
 * - Nobody bid: it closes without a winner.
 * - A bid that arrives after the end is refused, and does not change the winner.
 */
import { afterAll, beforeEach, expect, test } from 'vitest'
import { getAuctionView } from '../src/auctions/view.ts'
import { placeBid } from '../src/bidding/place-bid.ts'
import { db } from '../src/db/client.ts'
import { auctions } from '../src/db/schema.ts'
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

const fromNow = (milliseconds: number) => new Date(Date.now() + milliseconds)

async function endAuction(millisecondsAgo: number) {
  await db.update(auctions).set({ endsAt: fromNow(-millisecondsAgo) })
}

test('an auction that has not started is SCHEDULED and takes no bids', async () => {
  await addAuction({ startsAt: fromNow(HOUR), endsAt: fromNow(2 * HOUR) })

  expect(await placeBid(AUCTION_ID, newBid(ASHA, 100_000))).toMatchObject({
    code: 'AUCTION_NOT_STARTED',
  })
  expect(await getAuctionView(AUCTION_ID)).toMatchObject({ status: 'SCHEDULED' })
})

test('the result waits two seconds after the end, then the leader has won', async () => {
  await addAuction()
  await placeBid(AUCTION_ID, newBid(ASHA, 100_000))
  await placeBid(AUCTION_ID, newBid(RAVI, 120_000))

  await endAuction(500)
  expect(await getAuctionView(AUCTION_ID)).toMatchObject({ status: 'FINALIZING' })

  await endAuction(2000)
  expect(await getAuctionView(AUCTION_ID)).toMatchObject({
    status: 'CLOSED',
    leaderName: 'Bidder 2',
    currentBidPaise: 120_000,
  })
})

test('an auction without bids closes without a winner', async () => {
  await addAuction({ startsAt: fromNow(-2 * HOUR), endsAt: fromNow(-HOUR) })

  expect(await getAuctionView(AUCTION_ID)).toMatchObject({
    status: 'CLOSED',
    leaderId: null,
    currentBidPaise: null,
  })
})

test('a bid after the end is refused and does not change the winner', async () => {
  await addAuction()
  await placeBid(AUCTION_ID, newBid(ASHA, 100_000))
  await endAuction(HOUR)

  expect(await placeBid(AUCTION_ID, newBid(RAVI, 500_000))).toMatchObject({
    code: 'AUCTION_ENDED',
  })
  expect(await getAuctionView(AUCTION_ID)).toMatchObject({ leaderName: 'Bidder 1' })
})
