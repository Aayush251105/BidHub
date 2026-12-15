import type { auctions } from '../db/schema.ts'

type Auction = typeof auctions.$inferSelect

export interface Bid {
  bidderId: number
  amountPaise: number
}

export type BidResult =
  | { status: 'ACCEPTED' }
  | { status: 'REJECTED'; code: string; message: string }

export function minimumNextBid(auction: Auction) {
  if (auction.currentBidPaise === null) return auction.startingPricePaise
  return auction.currentBidPaise + auction.minIncrementPaise
}

/** Decides whether a bid is allowed. It only decides: saving the bid happens elsewhere. */
export function judgeBid(auction: Auction, bid: Bid, now: Date): BidResult {
  // The winner is already decided, so nothing may change any more.
  if (auction.status === 'CLOSED') {
    return reject('AUCTION_CLOSED', 'This auction is closed.')
  }
  if (now < auction.startsAt) {
    return reject('AUCTION_NOT_STARTED', 'This auction has not started yet.')
  }
  if (now >= auction.endsAt) {
    return reject('AUCTION_ENDED', 'This auction has ended.')
  }
  if (auction.leaderId === bid.bidderId) {
    return reject('ALREADY_LEADING', 'You are already the highest bidder.')
  }

  const minimum = minimumNextBid(auction)
  if (bid.amountPaise < minimum) {
    return reject('BID_TOO_LOW', `The minimum next bid is ${formatRupees(minimum)}.`)
  }
  return { status: 'ACCEPTED' }
}

function reject(code: string, message: string): BidResult {
  return { status: 'REJECTED', code, message }
}

function formatRupees(paise: number) {
  return `₹${(paise / 100).toLocaleString('en-IN')}`
}
