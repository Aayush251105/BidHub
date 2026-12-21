import { eq } from 'drizzle-orm'
import { sendAuctionUpdate } from '../auctions/live.ts'
import { db } from '../db/client.ts'
import { auctions, bids } from '../db/schema.ts'
import { lastSeenAuction, rememberAuction } from './last-seen.ts'
import { judgeBid, rejectEarly, type Bid, type BidResult } from './rules.ts'

/**
 * Judges one bid and saves it if accepted, then tells everyone watching if the price changed.
 * Returns `null` if the auction does not exist. Any server can run this: the row lock
 * makes bids on the same auction take turns, even when they arrive at different servers.
 *
 * The same bid sent twice is never placed twice: the second copy finds its bidder already
 * leading, or below the new minimum if someone has outbid them since.
 */
export async function placeBid(auctionId: number, bid: Bid, receivedAt = new Date()) {
  // receivedAt is when the bid arrived, noted before any waiting, so waiting never makes it late.
  // Most bids in a rush are too low. Refusing them here spares the lock for bids that can win.
  const oldCopy = lastSeenAuction(auctionId)
  const early = oldCopy && rejectEarly(oldCopy, bid, receivedAt)
  if (early) return early

  const result = await saveBid(auctionId, bid, receivedAt)

  if (result?.status === 'ACCEPTED') void sendAuctionUpdate(auctionId)
  return result
}

/** Everything in here is saved together, or not at all. */
async function saveBid(auctionId: number, bid: Bid, receivedAt: Date) {
  let savedAuction: typeof auctions.$inferSelect | undefined

  const result = await db.transaction(async (tx): Promise<BidResult | null> => {
    // "for update" locks the auction. Other bids on it wait here until we finish.
    const [auction] = await tx
      .select()
      .from(auctions)
      .where(eq(auctions.id, auctionId))
      .for('update')
    if (!auction) return null
    // Safe to remember even if this transaction fails: this row is already committed.
    rememberAuction(auction)

    const result = judgeBid(auction, bid, receivedAt)
    if (result.status === 'REJECTED') return result

    await tx.insert(bids).values({
      auctionId,
      bidderId: bid.bidderId,
      amountPaise: bid.amountPaise,
      // Postgres would use the time this transaction began, which is before the lock.
      createdAt: new Date(),
    })
    const [updated] = await tx
      .update(auctions)
      .set({
        currentBidPaise: bid.amountPaise,
        leaderId: bid.bidderId,
        version: auction.version + 1,
      })
      .where(eq(auctions.id, auctionId))
      .returning()
    savedAuction = updated
    return result
  })

  // Only now is the new price committed, so only now is it safe to remember.
  if (savedAuction) rememberAuction(savedAuction)
  return result
}
