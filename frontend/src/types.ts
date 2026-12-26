export type Status = 'SCHEDULED' | 'OPEN' | 'FINALIZING' | 'CLOSED'

export interface Auction {
  id: number
  itemName: string
  description: string | null
  sellerId: number | null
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

/** One auction on a list page. */
export interface AuctionSummary {
  id: number
  itemName: string
  startingPricePaise: number
  minIncrementPaise: number
  currentBidPaise: number | null
  startsAt: string
  endsAt: string
  status: Status
  leaderId: number | null
  leaderName: string | null
}

export type ListFilter = 'all' | 'live' | 'scheduled' | 'ended'

/** One page of auctions, from GET /api/auctions. */
export interface AuctionPage {
  auctions: AuctionSummary[]
  counts: Record<ListFilter, number>
  page: number
  pageSize: number
}

export interface NewAuction {
  itemName: string
  description?: string
  startingPricePaise: number
  minIncrementPaise: number
  startsAt: string
  endsAt: string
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
