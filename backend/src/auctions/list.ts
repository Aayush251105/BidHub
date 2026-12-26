import { asc, eq } from 'drizzle-orm'
import { auctionStatus } from '../bidding/rules.ts'
import { db } from '../db/client.ts'
import { auctions, users } from '../db/schema.ts'

/** Every auction, with what the list page shows, the soonest to end first. */
export async function listAuctions() {
  const rows = await db
    .select({ auction: auctions, leaderName: users.displayName })
    .from(auctions)
    .leftJoin(users, eq(users.id, auctions.leaderId))
    .orderBy(asc(auctions.endsAt), asc(auctions.id))

  const now = new Date()
  return rows.map(({ auction, leaderName }) => ({
    id: auction.id,
    itemName: auction.itemName,
    startingPricePaise: auction.startingPricePaise,
    minIncrementPaise: auction.minIncrementPaise,
    currentBidPaise: auction.currentBidPaise,
    startsAt: auction.startsAt,
    endsAt: auction.endsAt,
    status: auctionStatus(auction, now),
    leaderName,
  }))
}
