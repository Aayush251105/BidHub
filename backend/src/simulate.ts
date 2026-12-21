// A two-minute demo: Asha and Ravi bid against each other through Nginx and the two backends.
// Start them first (see the README), then run `npm run simulate` and open the link it prints.
// Each bid shows which backend handled it. Try stopping one backend halfway through.
//
// What it shows, in order:
// - a bid before the auction opens is refused
// - two equal bids at the same moment: the one that reached Nginx first leads
// - a bid that is too low, and a bid by the person already leading, are refused
// - the same bid sent twice counts once: the copy is refused because its bidder is leading
// - quick bidding in the last seconds, then a bid that arrives too late
// - if a bid gets no answer, it is sent again
import { setTimeout as delay } from 'node:timers/promises'
import type { getAuctionView } from './auctions/view.ts'
import type { BidResult } from './bidding/rules.ts'
import { db } from './db/client.ts'
import { auctions } from './db/schema.ts'

// Nginx, which passes each request to one of the two backends.
const SERVER = 'https://localhost'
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

/** Sends a bid like the page does, and prints the answer and which backend gave it. */
async function bid(person: Person, rupees: number) {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(`${auctionUrl}/bids`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: person.cookie },
      body: JSON.stringify({ amountPaise: rupees * 100 }),
    }).catch(() => null)

    // No answer. Sending it again is safe: if the first copy was saved, the rules refuse this one.
    if (!response?.ok) {
      if (attempt === 3) throw new Error('No answer after 3 attempts. Are the backends running?')
      console.log(`   ${person.name} bids ${formatRupees(rupees)}  ⚠️ no answer, sending again`)
      await delay(1000)
      continue
    }

    const result = (await response.json()) as BidResult
    const answer = result.status === 'ACCEPTED' ? '✅ accepted' : `❌ ${result.message}`
    // Nginx adds the address of the backend that answered, such as "192.168.65.254:3002".
    const backend = response.headers.get('x-backend')?.split(':').pop()
    console.log(`   ${person.name} bids ${formatRupees(rupees)}  ${answer}  (backend ${backend})`)
    return result.status === 'ACCEPTED'
  }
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
const answers = await Promise.all([bid(asha, 1000), bid(ravi, 1000)])
// Usually one is accepted and the other is too low. If the one that reached Nginx second
// was judged first, both are accepted: the earlier one takes over the tie.
acceptedBids += answers.filter(Boolean).length
// Either one can lead, so the rest of the demo follows whoever does.
const opening = await getAuction()
let [leader, challenger] = opening.leaderName === asha.name ? [asha, ravi] : [ravi, asha]

/** The challenger bids enough to take the lead. */
async function overtake(rupees: number) {
  if (!(await bid(challenger, rupees))) {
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
await overtake(2000)
await bid(leader, 2000)
console.log('   The copy is refused, so only one bid is saved')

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
  result.currentBidPaise === result.recentBids[0]?.amountPaise &&
  result.recentBids.length === acceptedBids
console.log(isCorrect ? '✅ Every answer matches what was saved\n' : '❌ The result does not match\n')
if (!isCorrect) process.exitCode = 1

await db.$client.end()
