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

const ASHA = 1
const RAVI = 2
const MEERA = 3

// One of each status for the list page. The camera stays auction 1, with no seller,
// so all three users can bid on it.
await db.insert(auctions).values([
  {
    itemName: 'Vintage camera',
    description: 'A 1970s 35mm film camera with its original leather case. Shutter and light meter work.',
    startingPricePaise: 100_000,
    minIncrementPaise: 10_000,
    startsAt: fromNow(0),
    endsAt: fromNow(24),
  },
  {
    itemName: 'Signed cricket bat',
    description: 'Full-size bat signed by the 2011 squad, with a certificate of authenticity.',
    sellerId: MEERA,
    startingPricePaise: 500_000,
    minIncrementPaise: 50_000,
    startsAt: fromNow(0),
    endsAt: fromNow(2),
  },
  {
    itemName: 'Mechanical keyboard',
    description: 'Tenkeyless keyboard in a walnut case, with linear switches and spare keycaps.',
    sellerId: RAVI,
    startingPricePaise: 300_000,
    minIncrementPaise: 20_000,
    startsAt: fromNow(0),
    endsAt: fromNow(6),
  },
  {
    itemName: 'First-press vinyl records',
    description: 'Five first-press LPs from the 1970s, cleaned and stored in new sleeves.',
    sellerId: ASHA,
    startingPricePaise: 200_000,
    minIncrementPaise: 10_000,
    startsAt: fromNow(24),
    endsAt: fromNow(48),
  },
])

// An auction that has ended, sold by Meera and won by Asha with one bid.
const wonAt = fromNow(-2)
const [ended] = await db
  .insert(auctions)
  .values({
    itemName: 'Old wristwatch',
    description: 'A hand-wound steel watch from 1972, recently serviced.',
    sellerId: MEERA,
    startingPricePaise: 150_000,
    minIncrementPaise: 10_000,
    startsAt: fromNow(-26),
    endsAt: fromNow(-1),
    version: 1,
    currentBidPaise: 150_000,
    leaderId: ASHA,
    leaderReceivedAt: wonAt,
  })
  .returning({ id: auctions.id })
await db
  .insert(bids)
  .values({ auctionId: ended!.id, bidderId: ASHA, amountPaise: 150_000, createdAt: wonAt })

console.log('Added 3 users and 5 auctions')
await db.$client.end()
