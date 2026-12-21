import { sql } from 'drizzle-orm'
import { forgetAuctions } from '../src/bidding/last-seen.ts'
import { db } from '../src/db/client.ts'
import { auctions, bids, users } from '../src/db/schema.ts'

const MINUTE = 60_000

export async function emptyTables() {
  await db.execute(sql`truncate ${users}, ${auctions}, ${bids} restart identity`)
  // Auction ids start again at 1, so what this process remembers about them is wrong now.
  forgetAuctions()
}

/** Adds bidders with the ids 1, 2, 3 and so on. They cannot sign in. */
export async function addBidders(count: number) {
  await db.insert(users).values(
    Array.from({ length: count }, (_, index) => ({
      username: `bidder${index + 1}`,
      displayName: `Bidder ${index + 1}`,
      passwordHash: 'not used here',
    })),
  )
}

export function newBid(bidderId: number, amountPaise: number) {
  return { bidderId, amountPaise }
}

/** Adds an open auction that starts at ₹1,000 with a ₹100 increment. */
export async function addAuction(changes: Partial<typeof auctions.$inferInsert> = {}) {
  await db.insert(auctions).values({
    itemName: 'Vintage camera',
    startingPricePaise: 100_000,
    minIncrementPaise: 10_000,
    startsAt: new Date(Date.now() - MINUTE),
    endsAt: new Date(Date.now() + MINUTE),
    ...changes,
  })
}
