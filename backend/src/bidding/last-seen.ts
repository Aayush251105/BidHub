import type { auctions } from '../db/schema.ts'

type Auction = typeof auctions.$inferSelect

/**
 * The newest copy of each auction this server has read from the database.
 * Each server keeps its own, so it may be behind. That is safe: it is only used to
 * reject bids early, and a price can only go up. Resetting the database while servers
 * are running would break that, so restart them after a reseed.
 */
const lastSeen = new Map<number, Auction>()

export function rememberAuction(auction: Auction) {
  const known = lastSeen.get(auction.id)
  // Reads can finish out of order, so an older copy must never replace a newer one.
  if (!known || auction.version > known.version) lastSeen.set(auction.id, auction)
}

export function lastSeenAuction(auctionId: number) {
  return lastSeen.get(auctionId)
}

/** For tests, which empty the tables and reuse auction ids. */
export function forgetAuctions() {
  lastSeen.clear()
}
