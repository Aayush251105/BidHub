import { eq } from 'drizzle-orm'
import { db } from '../db/client.ts'
import { auctions, bids } from '../db/schema.ts'
import { judgeBid, type Bid } from './rules.ts'

const bidsInProgress = new Set<Promise<unknown>>()

/** Returns `null` if the auction does not exist. */
export function placeBid(auctionId: number, bid: Bid) {
  // The time is noted before waiting in line, so a busy server never makes a bid late.
  const result = judgeAndSave(auctionId, bid, new Date())

  bidsInProgress.add(result)
  const remove = () => bidsInProgress.delete(result)
  result.then(remove, remove)
  return result
}

/** An auction must not close while bids that arrived in time are still in line. */
export async function waitForBidsInProgress() {
  await Promise.allSettled(bidsInProgress)
}

async function judgeAndSave(auctionId: number, bid: Bid, receivedAt: Date) {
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

    // Postgres would use the time this transaction began, which is before the wait in line.
    await tx.insert(bids).values({ auctionId, ...bid, createdAt: new Date() })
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
