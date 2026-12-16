import { sql } from 'drizzle-orm'
import { hashPassword } from '../auth/password.ts'
import { db } from './client.ts'
import { auctions, bidRequests, bids, users } from './schema.ts'

const HOUR = 60 * 60 * 1000
const PASSWORD = 'bidhub123'

// Start from empty tables, with ids counting from 1 again.
await db.execute(sql`truncate ${users}, ${auctions}, ${bids}, ${bidRequests} restart identity`)

await db.insert(users).values([
  { username: 'asha', displayName: 'Asha', passwordHash: await hashPassword(PASSWORD) },
  { username: 'ravi', displayName: 'Ravi', passwordHash: await hashPassword(PASSWORD) },
  { username: 'meera', displayName: 'Meera', passwordHash: await hashPassword(PASSWORD) },
])

await db.insert(auctions).values({
  itemName: 'Vintage camera',
  startingPricePaise: 100_000,
  minIncrementPaise: 10_000,
  startsAt: new Date(),
  endsAt: new Date(Date.now() + 24 * HOUR),
  status: 'OPEN',
})

console.log('Added 3 users and 1 auction')
await db.$client.end()
