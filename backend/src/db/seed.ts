import { sql } from 'drizzle-orm'
import { hashPassword } from '../auth/password.ts'
import { db } from './client.ts'
import { auctions, bids, users } from './schema.ts'

const HOUR = 60 * 60 * 1000
const PASSWORD = 'bidhub123'

// Start from empty tables, with ids counting from 1 again.
await db.execute(sql`truncate ${users}, ${auctions}, ${bids} restart identity`)

await db.insert(users).values([
  { username: 'asha', displayName: 'Asha', passwordHash: await hashPassword(PASSWORD) },
  { username: 'ravi', displayName: 'Ravi', passwordHash: await hashPassword(PASSWORD) },
  { username: 'meera', displayName: 'Meera', passwordHash: await hashPassword(PASSWORD) },
])

const fromNow = (hours: number) => new Date(Date.now() + hours * HOUR)

// One of each status for the list page. The camera stays auction 1.
await db.insert(auctions).values([
  {
    itemName: 'Vintage camera',
    startingPricePaise: 100_000,
    minIncrementPaise: 10_000,
    startsAt: fromNow(0),
    endsAt: fromNow(24),
  },
  {
    itemName: 'Signed cricket bat',
    startingPricePaise: 500_000,
    minIncrementPaise: 50_000,
    startsAt: fromNow(0),
    endsAt: fromNow(2),
  },
  {
    itemName: 'Mechanical keyboard',
    startingPricePaise: 300_000,
    minIncrementPaise: 20_000,
    startsAt: fromNow(0),
    endsAt: fromNow(6),
  },
  {
    itemName: 'First-press vinyl records',
    startingPricePaise: 200_000,
    minIncrementPaise: 10_000,
    startsAt: fromNow(24),
    endsAt: fromNow(48),
  },
])

// An auction that has ended, won by Asha (user 1) with one bid.
const wonAt = fromNow(-2)
const [ended] = await db
  .insert(auctions)
  .values({
    itemName: 'Old wristwatch',
    startingPricePaise: 150_000,
    minIncrementPaise: 10_000,
    startsAt: fromNow(-26),
    endsAt: fromNow(-1),
    version: 1,
    currentBidPaise: 150_000,
    leaderId: 1,
    leaderReceivedAt: wonAt,
  })
  .returning({ id: auctions.id })
await db
  .insert(bids)
  .values({ auctionId: ended!.id, bidderId: 1, amountPaise: 150_000, createdAt: wonAt })

console.log('Added 3 users and 5 auctions')
await db.$client.end()
