export type Status = 'SCHEDULED' | 'OPEN' | 'FINALIZING' | 'CLOSED'

export interface Auction {
  id: number
  itemName: string
  startsAt: string
  endsAt: string
  startingPricePaise: number
  minIncrementPaise: number
  currentBidPaise: number | null
  nextMinimumPaise: number
  leaderId: number | null
  leaderName: string | null
  recentBids: { id: number; bidderName: string; amountPaise: number; createdAt: string }[]
  version: number
  serverTime: string
}

/** One auction on the list page, from GET /api/auctions. */
export interface AuctionSummary {
  id: number
  itemName: string
  startingPricePaise: number
  minIncrementPaise: number
  currentBidPaise: number | null
  startsAt: string
  endsAt: string
  status: Status
  leaderName: string | null
}

export interface User {
  id: number
  displayName: string
}

export interface Bidder extends User {
  hasBid: boolean
}

export type BidResult =
  | { status: 'ACCEPTED' }
  | { status: 'REJECTED'; code: string; message: string }
