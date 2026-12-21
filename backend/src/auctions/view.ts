import { desc, eq } from 'drizzle-orm'
import { rememberAuction } from '../bidding/last-seen.ts'
import { auctionStatus, minimumNextBid } from '../bidding/rules.ts'
import { db } from '../db/client.ts'
import { auctions, bids, users } from '../db/schema.ts'

const RECENT_BIDS = 20

/** Everything the auction page shows. Returns `null` if the auction does not exist. */
export async function getAuctionView(auctionId: number) {
  return db.transaction(
    async (tx) => {
      const [row] = await tx
        .select({ auction: auctions, leaderName: users.displayName })
        .from(auctions)
        .leftJoin(users, eq(users.id, auctions.leaderId))
        .where(eq(auctions.id, auctionId))
      if (!row) return null
      // This read follows every accepted bid, so it keeps the early check up to date.
      rememberAuction(row.auction)

      const recentBids = await tx
        .select({
          id: bids.id,
          bidderName: users.displayName,
          amountPaise: bids.amountPaise,
          createdAt: bids.createdAt,
        })
        .from(bids)
        .innerJoin(users, eq(users.id, bids.bidderId))
        .where(eq(bids.auctionId, auctionId))
        .orderBy(desc(bids.createdAt), desc(bids.id))
        .limit(RECENT_BIDS)

      const now = new Date()
      return {
        ...row.auction,
        status: auctionStatus(row.auction, now),
        leaderName: row.leaderName,
        nextMinimumPaise: minimumNextBid(row.auction),
        recentBids,
        // Lets the page correct its countdown if the viewer's own clock is wrong.
        serverTime: now,
      }
    },
    // Both queries see the same moment, so the price always matches the history.
    { isolationLevel: 'repeatable read' },
  )
}
