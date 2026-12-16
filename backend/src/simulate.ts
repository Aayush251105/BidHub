// A two-minute demo: Asha and Ravi bid against each other through the real, running server.
// Start the backend first, then run `npm run simulate` and open the link it prints.
//
// What it shows, in order:
// - a bid before the auction opens is refused
// - two equal bids at the same moment: only one is accepted
// - a bid that is too low, and a bid by the person already leading, are refused
// - the same request sent twice counts as one bid
// - quick bidding in the last seconds, then a bid that arrives too late
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import type { getAuctionView } from './auctions/view.ts'
import type { BidResult } from './bidding/rules.ts'
import { db } from './db/client.ts'
import { auctions } from './db/schema.ts'

const SERVER = 'http://127.0.0.1:3000'
const PAGE = 'http://localhost:5173'
const PASSWORD = 'bidhub123'

// Seconds after the script starts.
const OPENS_AT = 15
const ENDS_AT = 115

interface Person {
  name: string
  cookie: string
}

type AuctionView = NonNullable<Awaited<ReturnType<typeof getAuctionView>>>

async function login(username: string): Promise<Person> {
  const response = await fetch(`${SERVER}/api/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password: PASSWORD }),
  })
  if (!response.ok) throw new Error(`Could not sign in as ${username}. Run npm run db:seed first.`)

  const { displayName } = (await response.json()) as { displayName: string }
  // Keep only "name=value", which is the part a browser sends back.
  const cookie = response.headers.getSetCookie()[0]!.split(';')[0]!
  return { name: displayName, cookie }
}

const asha = await login('asha')
const ravi = await login('ravi')

const startedAt = Date.now()
const [auction] = await db
  .insert(auctions)
  .values({
    itemName: 'Signed cricket bat',
    startingPricePaise: 100_000,
    minIncrementPaise: 10_000,
    startsAt: new Date(startedAt + OPENS_AT * 1000),
    endsAt: new Date(startedAt + ENDS_AT * 1000),
  })
  .returning({ id: auctions.id })
const auctionUrl = `${SERVER}/api/auctions/${auction!.id}`

let acceptedBids = 0

/** Sends a bid like the page does, and prints the answer. */
async function bid(person: Person, rupees: number, idempotencyKey: string = randomUUID()) {
  const response = await fetch(`${auctionUrl}/bids`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: person.cookie },
    body: JSON.stringify({ amountPaise: rupees * 100, idempotencyKey }),
  })
  if (!response.ok) throw new Error(`The server answered ${response.status} to a bid.`)

  const result = (await response.json()) as BidResult
  const answer = result.status === 'ACCEPTED' ? '✅ accepted' : `❌ ${result.message}`
  console.log(`   ${person.name} bids ${formatRupees(rupees)}  ${answer}`)
  return result.status === 'ACCEPTED'
}

async function getAuction() {
  return (await (await fetch(auctionUrl)).json()) as AuctionView
}

/** Waits for a moment in the demo, counted in seconds from the start. */
async function waitUntil(seconds: number) {
  await delay(Math.max(0, startedAt + seconds * 1000 - Date.now()))
}

function say(text: string) {
  const secondsLeft = Math.max(0, Math.ceil(ENDS_AT - (Date.now() - startedAt) / 1000))
  console.log(`\n[${secondsLeft}s left] ${text}`)
}

function formatRupees(rupees: number) {
  return `₹${rupees.toLocaleString('en-IN')}`
}

console.log(`\nSigned cricket bat: starts at ₹1,000, each bid at least ₹100 higher`)
console.log(`Watch it live: ${PAGE}/auctions/${auction!.id}`)

await waitUntil(8)
say('Ravi tries to bid before the auction opens')
await bid(ravi, 1000)

// One second extra, so the page has shown that the auction opened.
await waitUntil(OPENS_AT + 1)
say('Bidding is open. Both bid ₹1,000 at the same moment')
const [ashaWasFirst] = await Promise.all([bid(asha, 1000), bid(ravi, 1000)])
acceptedBids++
// Either one can be first, so the rest of the demo follows whoever is leading.
let [leader, challenger] = ashaWasFirst ? [asha, ravi] : [ravi, asha]

/** The challenger bids enough to take the lead. */
async function overtake(rupees: number, idempotencyKey?: string) {
  if (!(await bid(challenger, rupees, idempotencyKey))) {
    throw new Error('This bid should have been accepted. Did someone else bid on this auction?')
  }
  acceptedBids++
  ;[leader, challenger] = [challenger, leader]
}

await waitUntil(28)
say(`${challenger.name} raises by only ₹50`)
await bid(challenger, 1050)

await waitUntil(38)
say(`${challenger.name} bids properly and takes the lead`)
await overtake(1100)

await waitUntil(48)
say(`${leader.name} is already leading, but bids again`)
await bid(leader, 1500)

await waitUntil(58)
say(`${challenger.name} jumps ahead`)
await overtake(1500)

await waitUntil(70)
say(`${challenger.name}'s connection drops, so the same bid is sent twice`)
const key = randomUUID()
await overtake(2000, key)
await bid(leader, 2000, key)
console.log('   Same answer both times, but only one bid is saved')

await waitUntil(85)
say(`${challenger.name} bids again`)
await overtake(2500)

await waitUntil(ENDS_AT - 10)
say('The last 10 seconds')
for (let secondsLeft = 9; secondsLeft >= 1; secondsLeft--) {
  await waitUntil(ENDS_AT - secondsLeft)
  await overtake(2500 + (10 - secondsLeft) * 100)
}

await waitUntil(ENDS_AT + 0.1)
say(`Time is up. ${challenger.name} bids just too late`)
await bid(challenger, 5000)

let result = await getAuction()
while (result.status !== 'CLOSED') {
  await delay(200)
  result = await getAuction()
}

console.log('\n────────── RESULT ──────────')
console.log(`Winner:        ${result.leaderName}`)
console.log(`Price:         ${formatRupees(result.currentBidPaise! / 100)}`)
console.log(`Accepted bids: ${acceptedBids}`)
console.log(`Saved bids:    ${result.recentBids.length}`)

// Compare what the bidders were told with what the server saved.
const isCorrect =
  result.leaderName === leader.name &&
  result.winnerBidId === result.recentBids[0]?.id &&
  result.currentBidPaise === result.recentBids[0]?.amountPaise &&
  result.recentBids.length === acceptedBids
console.log(isCorrect ? '✅ Every answer matches what was saved\n' : '❌ The result does not match\n')
if (!isCorrect) process.exitCode = 1

await db.$client.end()
