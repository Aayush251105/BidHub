import { z } from 'zod'
import { db } from '../db/client.ts'
import { auctions } from '../db/schema.ts'

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
// Up to ₹10 crore, far beyond any real bid, so a typing mistake cannot overflow anything.
const MAX_PAISE = 10_000_000_000

export const newAuctionSchema = z.object({
  itemName: z.string().trim().min(2).max(80),
  description: z.string().trim().max(1000).optional(),
  startingPricePaise: z.number().int().positive().max(MAX_PAISE),
  minIncrementPaise: z.number().int().positive().max(MAX_PAISE),
  startsAt: z.coerce.date(),
  endsAt: z.coerce.date(),
})

type NewAuction = z.infer<typeof newAuctionSchema>

/** The reason the times are not allowed, or null if they are fine. */
export function problemWithTimes({ startsAt, endsAt }: NewAuction, now = new Date()) {
  // A minute of slack, for a form filled in with "now" and a clock that is slightly off.
  if (startsAt.getTime() < now.getTime() - MINUTE) return 'The start time is in the past.'
  if (endsAt.getTime() < startsAt.getTime() + MINUTE) {
    return 'The auction must run for at least a minute.'
  }
  if (endsAt.getTime() > startsAt.getTime() + 30 * DAY) {
    return 'The auction can run for at most 30 days.'
  }
  return null
}

/** Saves a new auction for this seller and returns its id. */
export async function createAuction(sellerId: number, auction: NewAuction) {
  const [created] = await db
    .insert(auctions)
    .values({ ...auction, description: auction.description || null, sellerId })
    .returning({ id: auctions.id })
  return created!
}
