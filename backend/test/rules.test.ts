/**
 * Tests the bid rules on their own, without a database.
 *
 * Edge cases:
 * - The first bid is exactly the starting price, or one paisa below it.
 * - A later bid is exactly the minimum, or between the current bid and the minimum.
 * - The leader tries to outbid themselves.
 * - A bid arrives one millisecond before the start, or exactly at the start.
 * - A bid arrives one millisecond before the end, or exactly at the end.
 * - The auction is already closed.
 */
import { expect, test } from 'vitest'
import { judgeBid } from '../src/bidding/rules.ts'

const ASHA = 1
const RAVI = 2

const start = new Date('2026-12-16T17:00:00Z')
const during = new Date('2026-12-16T17:30:00Z')
const end = new Date('2026-12-16T18:00:00Z')

const newAuction = {
  id: 1,
  itemName: 'Vintage camera',
  startingPricePaise: 100_000,
  minIncrementPaise: 10_000,
  startsAt: start,
  endsAt: end,
  status: 'OPEN' as const,
  version: 0,
  currentBidPaise: null,
  leaderId: null,
  winnerBidId: null,
}
const ledByAsha = { ...newAuction, currentBidPaise: 150_000, leaderId: ASHA }

test('the first bid can equal the starting price', () => {
  const result = judgeBid(newAuction, { bidderId: ASHA, amountPaise: 100_000 }, during)
  expect(result).toEqual({ status: 'ACCEPTED' })
})

test('the first bid cannot be below the starting price', () => {
  const result = judgeBid(newAuction, { bidderId: ASHA, amountPaise: 99_999 }, during)
  expect(result).toMatchObject({ code: 'BID_TOO_LOW' })
})

test('a later bid can equal the current bid plus the increment', () => {
  const result = judgeBid(ledByAsha, { bidderId: RAVI, amountPaise: 160_000 }, during)
  expect(result).toEqual({ status: 'ACCEPTED' })
})

test('a bid that is too low is told the minimum', () => {
  const result = judgeBid(ledByAsha, { bidderId: RAVI, amountPaise: 155_000 }, during)
  expect(result).toEqual({
    status: 'REJECTED',
    code: 'BID_TOO_LOW',
    message: 'The minimum next bid is ₹1,600.',
  })
})

test('the leader cannot outbid themselves', () => {
  const result = judgeBid(ledByAsha, { bidderId: ASHA, amountPaise: 200_000 }, during)
  expect(result).toMatchObject({ code: 'ALREADY_LEADING' })
})

test('bidding opens exactly at the start time', () => {
  const bid = { bidderId: ASHA, amountPaise: 100_000 }
  const justBefore = new Date(start.getTime() - 1)

  expect(judgeBid(newAuction, bid, justBefore)).toMatchObject({ code: 'AUCTION_NOT_STARTED' })
  expect(judgeBid(newAuction, bid, start)).toEqual({ status: 'ACCEPTED' })
})

test('bidding stops exactly at the end time', () => {
  const bid = { bidderId: ASHA, amountPaise: 100_000 }
  const justBefore = new Date(end.getTime() - 1)

  expect(judgeBid(newAuction, bid, justBefore)).toEqual({ status: 'ACCEPTED' })
  expect(judgeBid(newAuction, bid, end)).toMatchObject({ code: 'AUCTION_ENDED' })
})

test('a closed auction takes no bids', () => {
  const closed = { ...ledByAsha, status: 'CLOSED' as const }
  const result = judgeBid(closed, { bidderId: RAVI, amountPaise: 200_000 }, during)
  expect(result).toMatchObject({ code: 'AUCTION_CLOSED' })
})
