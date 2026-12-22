// Sends thousands of bids at one auction through Nginx, then checks the database.
// Start Nginx and the backends first, then run `npm run load-test`. Each bidder sends about
// 100 bids in seconds, far over the backends' own bid limit, so start them with a high one:
// `BID_RATE_LIMIT=1000000 npm run start:2`.
// It adds 50 bidders (load1 to load50) and a new auction to the database in .env.
//
// Settings, all optional:  BIDS=5000  AT_ONCE=200  SERVER=https://localhost:8443
import { count, eq, max } from 'drizzle-orm'
import { hashPassword } from './auth/password.ts'
import type { BidResult } from './bidding/rules.ts'
import { db } from './db/client.ts'
import { auctions, bids, users } from './db/schema.ts'

// Nginx's load-test door, which has no rate limits. Port 443 would refuse most of the bids.
const SERVER = process.env.SERVER ?? 'https://localhost:8443'
const BIDS = Number(process.env.BIDS ?? 5000)
// How many bids are waiting for an answer at any moment.
const AT_ONCE = Number(process.env.AT_ONCE ?? 200)
const BIDDERS = 50
const PASSWORD = 'bidhub123'
const INCREMENT_PAISE = 10_000

// The same password for everyone, so it is hashed once.
const passwordHash = await hashPassword(PASSWORD)
await db
  .insert(users)
  .values(
    Array.from({ length: BIDDERS }, (_, index) => ({
      username: `load${index + 1}`,
      displayName: `Load ${index + 1}`,
      passwordHash,
    })),
  )
  .onConflictDoNothing()

const cookies = await Promise.all(
  Array.from({ length: BIDDERS }, async (_, index) => {
    const response = await fetch(`${SERVER}/api/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: `load${index + 1}`, password: PASSWORD }),
    })
    if (!response.ok) throw new Error(`Could not sign in through ${SERVER}. Is everything running?`)
    return response.headers.getSetCookie()[0]!.split(';')[0]!
  }),
)

const [auction] = await db
  .insert(auctions)
  .values({
    itemName: `Load test, ${BIDS} bids`,
    startingPricePaise: 100_000,
    minIncrementPaise: INCREMENT_PAISE,
    startsAt: new Date(),
    endsAt: new Date(Date.now() + 60 * 60 * 1000),
  })
  .returning({ id: auctions.id })
const auctionId = auction!.id

const answers = new Map<string, number>()
const backends = new Map<string, number>()
let acceptedPaise = 0
let failures = 0

/** Bid number `index` is ₹100 higher than the one before, from the bidders in turn. */
async function sendBid(index: number) {
  const response = await fetch(`${SERVER}/api/auctions/${auctionId}/bids`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: cookies[index % BIDDERS]! },
    body: JSON.stringify({ amountPaise: 100_000 + index * INCREMENT_PAISE }),
  }).catch(() => null)
  // The backends' own bid limit refused it: they were not started with a high BID_RATE_LIMIT.
  if (response?.status === 429) {
    answers.set('RATE_LIMITED', (answers.get('RATE_LIMITED') ?? 0) + 1)
    return
  }
  if (!response?.ok) {
    failures++
    return
  }

  const result = (await response.json()) as BidResult
  const answer = result.status === 'ACCEPTED' ? 'ACCEPTED' : result.code
  answers.set(answer, (answers.get(answer) ?? 0) + 1)
  if (result.status === 'ACCEPTED') {
    acceptedPaise = Math.max(acceptedPaise, 100_000 + index * INCREMENT_PAISE)
  }
  const backend = response.headers.get('x-backend')?.split(':').pop() ?? 'direct'
  backends.set(backend, (backends.get(backend) ?? 0) + 1)
}

console.log(`Sending ${BIDS} rising bids to ${SERVER}, ${AT_ONCE} at a time…`)
const startedAt = performance.now()
let next = 0
// Each worker sends one bid, waits for its answer, then sends the next one.
await Promise.all(
  Array.from({ length: AT_ONCE }, async () => {
    while (next < BIDS) await sendBid(next++)
  }),
)
const seconds = (performance.now() - startedAt) / 1000

const [saved] = await db
  .select({ count: count(), highest: max(bids.amountPaise) })
  .from(bids)
  .where(eq(bids.auctionId, auctionId))
const [final] = await db.select().from(auctions).where(eq(auctions.id, auctionId))
const accepted = answers.get('ACCEPTED') ?? 0

console.log(`\nTime:        ${seconds.toFixed(2)} s, ${Math.round(BIDS / seconds)} bids a second`)
console.log(`Answers:     ${[...answers].map(([answer, n]) => `${answer} ${n}`).join(', ')}`)
console.log(`No answer:   ${failures}`)
console.log(`Backends:    ${[...backends].map(([backend, n]) => `${backend}: ${n}`).join(', ')}`)

// What the bidders were told must match what was saved.
const checks = [
  ['Every "accepted" bid is saved, and nothing else', saved!.count === accepted],
  ['The price is the highest accepted bid', final!.currentBidPaise === acceptedPaise],
  ['The price is the highest saved bid', final!.currentBidPaise === saved!.highest],
  ['The version went up once per accepted bid', final!.version === accepted],
] as const
console.log()
for (const [check, passed] of checks) console.log(`${passed ? '✅' : '❌'} ${check}`)
if (checks.some(([, passed]) => !passed)) process.exitCode = 1

await db.$client.end()
