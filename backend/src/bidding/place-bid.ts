import { eq } from 'drizzle-orm'
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import { sendAuctionUpdate, shareAuction } from '../auctions/live.ts'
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
  const early = rejectFromLastSeen(auctionId, bid, receivedAt)
  if (early) return early

  const result = await saveBid(auctionId, bid, receivedAt)

  if (result?.status === 'ACCEPTED') void sendAuctionUpdate(auctionId)
  return result
}

/** Refuses a bid that the newest copy of the auction this server has seen already rules out. */
function rejectFromLastSeen(auctionId: number, bid: Bid, receivedAt: Date) {
  const oldCopy = lastSeenAuction(auctionId)
  return oldCopy ? rejectEarly(oldCopy, bid, receivedAt) : null
}

async function saveBid(auctionId: number, bid: Bid, receivedAt: Date) {
  // Taken by hand rather than by db.transaction, so we can look again before starting.
  const client = await db.$client.connect()
  let failure: Error | undefined
  try {
    // Most bids that lose became too low while waiting for a connection. Refusing them
    // here, before BEGIN, spares the database the transaction and the lock.
    const early = rejectFromLastSeen(auctionId, bid, receivedAt)
    if (early) return early

    return await judgeAndSave(drizzle({ client }), auctionId, bid, receivedAt)
  } catch (error) {
    failure = error as Error
    throw error
  } finally {
    // A connection that failed is thrown away rather than handed to the next bid.
    client.release(failure)
  }
}

/** Everything in here is saved together, or not at all. */
async function judgeAndSave(connection: NodePgDatabase, auctionId: number, bid: Bid, receivedAt: Date) {
  let savedAuction: typeof auctions.$inferSelect | undefined

  const result = await connection.transaction(async (tx): Promise<BidResult | null> => {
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
        leaderReceivedAt: receivedAt,
        version: auction.version + 1,
      })
      .where(eq(auctions.id, auctionId))
      .returning()
    savedAuction = updated
    return result
  })

  // Only now is the new price committed, so only now is it safe to remember and share.
  if (savedAuction) {
    rememberAuction(savedAuction)
    shareAuction(savedAuction)
  }
  return result
}
