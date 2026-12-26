import type { auctions } from '../db/schema.ts'

type Auction = typeof auctions.$inferSelect

/** Bids that arrived just before the end may still be waiting to be saved, so we wait this long. */
export const RESULT_DELAY_MS = 2000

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

/**
 * Works out the status from the time, so no background job has to open or close auctions.
 * Whoever leads once the auction is CLOSED has won.
 */
export function auctionStatus(auction: Auction, now: Date) {
  const time = now.getTime()
  if (time < auction.startsAt.getTime()) return 'SCHEDULED'
  if (time < auction.endsAt.getTime()) return 'OPEN'
  if (time < auction.endsAt.getTime() + RESULT_DELAY_MS) return 'FINALIZING'
  return 'CLOSED'
}

/** Decides whether a bid is allowed. It only decides: saving the bid happens elsewhere. */
export function judgeBid(auction: Auction, bid: Bid, now: Date): BidResult {
  if (auction.sellerId === bid.bidderId) return ownAuction()
  // `now` is when the bid arrived, so a bid that waited to be judged is never late.
  if (now < auction.startsAt) {
    return reject('AUCTION_NOT_STARTED', 'This auction has not started yet.')
  }
  if (now >= auction.endsAt) {
    return reject('AUCTION_ENDED', 'This auction has ended.')
  }
  if (auction.leaderId === bid.bidderId) {
    return reject('ALREADY_LEADING', 'You are already the highest bidder.')
  }
  if (isEarlierTie(auction, bid, now)) return { status: 'ACCEPTED' }

  const minimum = minimumNextBid(auction)
  if (bid.amountPaise < minimum) {
    return reject('BID_TOO_LOW', `The minimum next bid is ${formatRupees(minimum)}.`)
  }
  return { status: 'ACCEPTED' }
}

/**
 * The same amount as the leading bid, but it reached Nginx first: a failing server delayed
 * it. The earlier bid takes the lead. Higher bids are never undone, whatever their order.
 */
function isEarlierTie(auction: Auction, bid: Bid, now: Date) {
  return (
    bid.amountPaise === auction.currentBidPaise &&
    auction.leaderReceivedAt !== null &&
    now < auction.leaderReceivedAt
  )
}

/**
 * Rejects a bid using an older copy of the auction, or returns null if it can't be sure.
 * The seller and times never change and the minimum only goes up, so a bid refused on an old copy
 * would be refused on the latest one too. The leader can change, so being the leader is
 * never a reason to refuse here on its own.
 */
export function rejectEarly(oldCopy: Auction, bid: Bid, now: Date): BidResult | null {
  // The seller never changes either.
  if (oldCopy.sellerId === bid.bidderId) return ownAuction()
  if (now < oldCopy.startsAt) {
    return reject('AUCTION_NOT_STARTED', 'This auction has not started yet.')
  }
  if (now >= oldCopy.endsAt) {
    return reject('AUCTION_ENDED', 'This auction has ended.')
  }
  const minimum = minimumNextBid(oldCopy)
  // Not sure: it may take the lead from a later bid of the same amount. The database decides.
  if (isEarlierTie(oldCopy, bid, now)) return null
  if (bid.amountPaise < minimum) {
    // Refused either way. Give the reason judgeBid would most likely give: a resent copy
    // of a bid that is leading should hear "already leading", not "too low".
    if (oldCopy.leaderId === bid.bidderId) {
      return reject('ALREADY_LEADING', 'You are already the highest bidder.')
    }
    return reject('BID_TOO_LOW', `The minimum next bid is ${formatRupees(minimum)}.`)
  }
  return null
}

function ownAuction() {
  return reject('OWN_AUCTION', 'You cannot bid on your own auction.')
}

function reject(code: string, message: string): BidResult {
  return { status: 'REJECTED', code, message }
}

function formatRupees(paise: number) {
  return `₹${(paise / 100).toLocaleString('en-IN')}`
}
