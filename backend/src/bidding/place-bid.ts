import { and, eq } from 'drizzle-orm'
import { sendAuctionUpdate } from '../auctions/live.ts'
import { db } from '../db/client.ts'
import { auctions, bidRequests, bids } from '../db/schema.ts'
import { judgeBid, type Bid, type BidResult } from './rules.ts'

export interface BidRequest extends Bid {
  /** Identifies this bid, so that sending it twice places it only once. */
  idempotencyKey: string
}

/**
 * Judges one bid and saves the answer, then tells everyone watching if the price changed.
 * Returns `null` if the auction does not exist. Any server can run this: the row lock
 * makes bids on the same auction take turns, even when they arrive at different servers.
 */
export async function placeBid(auctionId: number, bid: BidRequest) {
  // Noted before waiting for the lock, so waiting never makes a bid late.
  const receivedAt = new Date()
  const result = await saveBid(auctionId, bid, receivedAt)

  if (result?.status === 'ACCEPTED') void sendAuctionUpdate(auctionId)
  return result
}

/** Everything in here is saved together, or not at all. */
async function saveBid(auctionId: number, bid: BidRequest, receivedAt: Date) {
  return db.transaction(async (tx): Promise<BidResult | null> => {
    // "for update" locks the auction. Other bids on it wait here until we finish.
    const [auction] = await tx
      .select()
      .from(auctions)
      .where(eq(auctions.id, auctionId))
      .for('update')
    if (!auction) return null

    // Sent before, for example because the answer was lost: give the same answer again.
    const [earlier] = await tx
      .select()
      .from(bidRequests)
      .where(
        and(
          eq(bidRequests.bidderId, bid.bidderId),
          eq(bidRequests.idempotencyKey, bid.idempotencyKey),
        ),
      )
    if (earlier) return repeatAnswer(earlier, auctionId, bid)

    const result = judgeBid(auction, bid, receivedAt)
    const [request] = await tx
      .insert(bidRequests)
      .values({
        ...bid,
        auctionId,
        receivedAt,
        status: result.status,
        reason: result.status === 'REJECTED' ? result.code : null,
        message: result.status === 'REJECTED' ? result.message : null,
      })
      .returning({ id: bidRequests.id })
    if (result.status === 'REJECTED') return result

    await tx.insert(bids).values({
      auctionId,
      bidderId: bid.bidderId,
      amountPaise: bid.amountPaise,
      requestId: request!.id,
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

function repeatAnswer(
  earlier: typeof bidRequests.$inferSelect,
  auctionId: number,
  bid: BidRequest,
): BidResult {
  if (earlier.auctionId !== auctionId || earlier.amountPaise !== bid.amountPaise) {
    return {
      status: 'REJECTED',
      code: 'IDEMPOTENCY_CONFLICT',
      message: 'This request was already used for a different bid.',
    }
  }
  if (earlier.status === 'ACCEPTED') return { status: 'ACCEPTED' }
  return { status: 'REJECTED', code: earlier.reason!, message: earlier.message! }
}
