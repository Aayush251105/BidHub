import { setTimeout as delay } from 'node:timers/promises'
import { and, desc, eq, inArray, lte, sql } from 'drizzle-orm'
import { waitForBidsInProgress } from '../bidding/place-bid.ts'
import { db } from '../db/client.ts'
import { auctions, bids } from '../db/schema.ts'
import { sendAuctionUpdate } from './live.ts'

const ONE_SECOND = 1000

/** Opens and closes auctions on time, for as long as the server runs. */
export async function runAuctionClock() {
  for (;;) {
    try {
      await openDueAuctions()
      await closeDueAuctions()
    } catch (error) {
      // For example, the database is down. The next round tries again.
      console.error('Could not update the auctions', error)
    }
    await delay(ONE_SECOND)
  }
}

export async function openDueAuctions() {
  const opened = await db
    .update(auctions)
    .set({ status: 'OPEN', version: sql`${auctions.version} + 1` })
    .where(and(eq(auctions.status, 'SCHEDULED'), lte(auctions.startsAt, new Date())))
    .returning({ id: auctions.id })

  for (const { id } of opened) await sendAuctionUpdate(id)
}

export async function closeDueAuctions() {
  // FINALIZING means that time is up, but the last bids in line are still being judged.
  const ended = await db
    .update(auctions)
    .set({ status: 'FINALIZING', version: sql`${auctions.version} + 1` })
    .where(
      and(inArray(auctions.status, ['SCHEDULED', 'OPEN']), lte(auctions.endsAt, new Date())),
    )
    .returning({ id: auctions.id })
  for (const { id } of ended) await sendAuctionUpdate(id)

  // Also finds auctions that were left here when the server stopped.
  const finalizing = await db
    .select({ id: auctions.id })
    .from(auctions)
    .where(eq(auctions.status, 'FINALIZING'))
  if (finalizing.length === 0) return

  await waitForBidsInProgress()
  for (const { id } of finalizing) {
    await closeAuction(id)
    await sendAuctionUpdate(id)
  }
}

async function closeAuction(id: number) {
  await db.transaction(async (tx) => {
    // The same lock that bids use, so closing and bidding never overlap.
    const [auction] = await tx.select().from(auctions).where(eq(auctions.id, id)).for('update')
    if (!auction || auction.status === 'CLOSED') return

    const [highestBid] = await tx
      .select({ id: bids.id })
      .from(bids)
      .where(eq(bids.auctionId, id))
      .orderBy(desc(bids.amountPaise))
      .limit(1)

    await tx
      .update(auctions)
      .set({
        status: 'CLOSED',
        // Stays empty if nobody bid.
        winnerBidId: highestBid?.id,
        version: auction.version + 1,
      })
      .where(eq(auctions.id, id))
  })
}
