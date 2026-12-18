import { eq } from 'drizzle-orm'
import { sendAuctionUpdate } from '../auctions/live.ts'
import { db } from '../db/client.ts'
import { auctions, bids } from '../db/schema.ts'
import { judgeBid, type Bid, type BidResult } from './rules.ts'

/**
 * Judges one bid and saves it if accepted, then tells everyone watching if the price changed.
 * Returns `null` if the auction does not exist. Any server can run this: the row lock
 * makes bids on the same auction take turns, even when they arrive at different servers.
 *
 * The same bid sent twice is never placed twice: the second copy finds its bidder already
 * leading, or below the new minimum if someone has outbid them since.
 */
export async function placeBid(auctionId: number, bid: Bid) {
  // Noted before waiting for the lock, so waiting never makes a bid late.
  const receivedAt = new Date()
  const result = await saveBid(auctionId, bid, receivedAt)

  if (result?.status === 'ACCEPTED') void sendAuctionUpdate(auctionId)
  return result
}

/** Everything in here is saved together, or not at all. */
async function saveBid(auctionId: number, bid: Bid, receivedAt: Date) {
  return db.transaction(async (tx): Promise<BidResult | null> => {
    // "for update" locks the auction. Other bids on it wait here until we finish.
    const [auction] = await tx
      .select()
      .from(auctions)
      .where(eq(auctions.id, auctionId))
      .for('update')
    if (!auction) return null

    const result = judgeBid(auction, bid, receivedAt)
    if (result.status === 'REJECTED') return result

    await tx.insert(bids).values({
      auctionId,
      bidderId: bid.bidderId,
      amountPaise: bid.amountPaise,
      // Postgres would use the time this transaction began, which is before the lock.
      createdAt: new Date(),
    })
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
