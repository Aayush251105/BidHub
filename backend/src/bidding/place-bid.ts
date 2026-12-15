import { eq } from 'drizzle-orm'
import { db } from '../db/client.ts'
import { auctions, bids } from '../db/schema.ts'
import { judgeBid, type Bid } from './rules.ts'

/** Returns `null` if the auction does not exist. */
export async function placeBid(auctionId: number, bid: Bid) {
  // Noted before waiting in line, so a busy server never makes a bid late.
  const receivedAt = new Date()

  return db.transaction(async (tx) => {
    // "for update" locks the auction, so bids on it are handled one at a time.
    // wait in line for the lock, then check the auction's current state and decide whether to accept the bid.
    const [auction] = await tx
      .select()
      .from(auctions)
      .where(eq(auctions.id, auctionId))
      .for('update')
    if (!auction) return null

    const result = judgeBid(auction, bid, receivedAt)
    if (result.status === 'REJECTED') return result

    await tx.insert(bids).values({ auctionId, ...bid })
    await tx
      .update(auctions)
      .set({
        currentBidPaise: bid.amountPaise,
        leaderId: bid.bidderId,
        version: auction.version + 1,
      })
      .where(eq(auctions.id, auctionId))

    return result
  })
}
