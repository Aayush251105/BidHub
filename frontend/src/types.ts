export interface Auction {
  id: number
  itemName: string
  status: 'SCHEDULED' | 'OPEN' | 'FINALIZING' | 'CLOSED'
  startsAt: string
  endsAt: string
  startingPricePaise: number
  currentBidPaise: number | null
  nextMinimumPaise: number
  leaderId: number | null
  leaderName: string | null
  recentBids: { id: number; bidderName: string; amountPaise: number; createdAt: string }[]
  version: number
  serverTime: string
}

export interface Bidder {
  id: number
  displayName: string
  hasBid: boolean
}

export type BidResult =
  | { status: 'ACCEPTED' }
  | { status: 'REJECTED'; code: string; message: string }
