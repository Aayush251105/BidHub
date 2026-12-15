import { eq } from 'drizzle-orm'
import { db } from '../db/client.ts'
import { auctions, bids } from '../db/schema.ts'
import { judgeBid, type Bid } from './rules.ts'

/** Returns `null` if the auction does not exist. */
export async function placeBid(auctionId: number, bid: Bid) {
  const [auction] = await db.select().from(auctions).where(eq(auctions.id, auctionId))
  if (!auction) return null

  const result = judgeBid(auction, bid, new Date())
  if (result.status === 'REJECTED') return result

  // Not safe yet when two bids arrive at the same moment. Step 5 fixes this.
  await db.insert(bids).values({ auctionId, ...bid })
  await db
    .update(auctions)
    .set({
      currentBidPaise: bid.amountPaise,
      leaderId: bid.bidderId,
      version: auction.version + 1,
    })
    .where(eq(auctions.id, auctionId))

  return result
}
