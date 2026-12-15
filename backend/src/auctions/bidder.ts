import { and, eq } from 'drizzle-orm'
import { db } from '../db/client.ts'
import { bids, users } from '../db/schema.ts'

/** Tells the page who is signed in, and whether they have bid on this auction. */
export async function getBidder(auctionId: number, userId: number) {
  const [user] = await db
    .select({ id: users.id, displayName: users.displayName })
    .from(users)
    .where(eq(users.id, userId))
  if (!user) return null

  const bidCount = await db.$count(
    bids,
    and(eq(bids.auctionId, auctionId), eq(bids.bidderId, userId)),
  )
  return { ...user, hasBid: bidCount > 0 }
}
