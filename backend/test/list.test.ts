/**
 * Tests the lists of auctions: all of them, the ones you sell, and the ones you bid on.
 *
 * Edge cases:
 * - There are no auctions at all.
 * - One auction of each status: SCHEDULED, OPEN, FINALIZING and CLOSED. FINALIZING counts as live.
 * - Live first, the soonest to end first, then scheduled, then ended, the most recent first.
 * - Each filter shows only its auctions, and the counts cover every filter.
 * - An auction nobody has bid on has no current bid and no leader.
 * - 19 auctions make two pages: 18, then 1. A page past the end is empty.
 * - "Mine" and "my bids" need a sign-in, and show only your own auctions and bids.
 * - A page number or filter that makes no sense is refused.
 */
import { afterAll, beforeEach, expect, test } from 'vitest'
import { app } from '../src/app.ts'
import { hashPassword } from '../src/auth/password.ts'
import { placeBid } from '../src/bidding/place-bid.ts'
import { db } from '../src/db/client.ts'
import { users } from '../src/db/schema.ts'
import { addAuction, emptyTables, newBid } from './sample-data.ts'

const ASHA = 1
const RAVI = 2
const HOUR = 60 * 60 * 1000

beforeEach(async () => {
  await emptyTables()
  const passwordHash = await hashPassword('secret')
  await db.insert(users).values([
    { username: 'asha', displayName: 'Asha', passwordHash },
    { username: 'ravi', displayName: 'Ravi', passwordHash },
  ])
})
afterAll(async () => {
  await app.close()
  await db.$client.end()
})

const fromNow = (milliseconds: number) => new Date(Date.now() + milliseconds)

async function getList(query = '', username?: string) {
  const cookies: Record<string, string> = {}
  if (username) {
    const login = await app.inject({
      method: 'POST',
      url: '/api/login',
      payload: { username, password: 'secret' },
    })
    cookies.bidhub_session = login.cookies[0]!.value
  }
  return app.inject({ url: `/api/auctions${query}`, cookies })
}

const names = (body: { auctions: { itemName: string }[] }) => body.auctions.map((a) => a.itemName)

async function addOneOfEach() {
  await addAuction({ itemName: 'Scheduled', startsAt: fromNow(HOUR), endsAt: fromNow(2 * HOUR) })
  await addAuction({ itemName: 'Open late', endsAt: fromNow(2 * HOUR) })
  await addAuction({ itemName: 'Open soon', endsAt: fromNow(HOUR) })
  await addAuction({ itemName: 'Finalizing', startsAt: fromNow(-HOUR), endsAt: fromNow(-1000) })
  await addAuction({ itemName: 'Closed long ago', startsAt: fromNow(-3 * HOUR), endsAt: fromNow(-2 * HOUR) })
  await addAuction({ itemName: 'Closed recently', startsAt: fromNow(-2 * HOUR), endsAt: fromNow(-HOUR) })
}

test('no auctions gives an empty page', async () => {
  const response = await getList()

  expect(response.statusCode).toBe(200)
  expect(response.json()).toEqual({
    auctions: [],
    counts: { all: 0, live: 0, scheduled: 0, ended: 0 },
    page: 1,
    pageSize: 18,
  })
})

test('live auctions come first, then scheduled, then ended', async () => {
  await addOneOfEach()

  const body = (await getList()).json()

  expect(names(body)).toEqual([
    'Finalizing',
    'Open soon',
    'Open late',
    'Scheduled',
    'Closed recently',
    'Closed long ago',
  ])
  expect(body.auctions.map((a: { status: string }) => a.status)).toEqual([
    'FINALIZING',
    'OPEN',
    'OPEN',
    'SCHEDULED',
    'CLOSED',
    'CLOSED',
  ])
  expect(body.counts).toEqual({ all: 6, live: 3, scheduled: 1, ended: 2 })
})

test('each filter shows only its auctions', async () => {
  await addOneOfEach()

  expect(names((await getList('?status=live')).json())).toEqual(['Finalizing', 'Open soon', 'Open late'])
  expect(names((await getList('?status=scheduled')).json())).toEqual(['Scheduled'])
  expect(names((await getList('?status=ended')).json())).toEqual(['Closed recently', 'Closed long ago'])
})

test('an auction shows its current bid and leader, or none before any bid', async () => {
  await addAuction()
  expect((await getList()).json().auctions[0]).toMatchObject({
    id: 1,
    itemName: 'Vintage camera',
    startingPricePaise: 100_000,
    minIncrementPaise: 10_000,
    currentBidPaise: null,
    leaderId: null,
    leaderName: null,
  })

  await placeBid(1, newBid(ASHA, 120_000), new Date())
  expect((await getList()).json().auctions[0]).toMatchObject({
    currentBidPaise: 120_000,
    leaderId: ASHA,
    leaderName: 'Asha',
  })
})

test('19 auctions make two pages', async () => {
  for (let index = 1; index <= 19; index++) {
    await addAuction({ itemName: `Item ${index}`, endsAt: fromNow(index * HOUR) })
  }

  const first = (await getList()).json()
  const second = (await getList('?page=2')).json()
  const third = (await getList('?page=3')).json()

  expect(first.auctions).toHaveLength(18)
  expect(names(second)).toEqual(['Item 19'])
  expect(third.auctions).toEqual([])
  expect(second.counts.all).toBe(19)
})

test('"mine" shows only the auctions you sell', async () => {
  await addAuction({ itemName: 'Asha sells', sellerId: ASHA })
  await addAuction({ itemName: 'Ravi sells', sellerId: RAVI })
  await addAuction({ itemName: 'Nobody sells' })

  const body = (await getList('?seller=me', 'asha')).json()

  expect(names(body)).toEqual(['Asha sells'])
  expect(body.counts.all).toBe(1)
})

test('"my bids" shows only the auctions you bid on, once each', async () => {
  await addAuction({ itemName: 'Bid twice' })
  await addAuction({ itemName: 'Ravi only' })
  await addAuction({ itemName: 'No bids' })
  await placeBid(1, newBid(ASHA, 100_000), new Date())
  await placeBid(1, newBid(RAVI, 110_000), new Date())
  await placeBid(1, newBid(ASHA, 120_000), new Date())
  await placeBid(2, newBid(RAVI, 100_000), new Date())

  expect(names((await getList('?bidder=me', 'asha')).json())).toEqual(['Bid twice'])
  expect(names((await getList('?bidder=me', 'ravi')).json()).sort()).toEqual(['Bid twice', 'Ravi only'])
})

test('"mine" and "my bids" need a sign-in', async () => {
  expect((await getList('?seller=me')).statusCode).toBe(401)
  expect((await getList('?bidder=me')).statusCode).toBe(401)
})

test('a filter or page that makes no sense is refused', async () => {
  expect((await getList('?status=sold')).statusCode).toBe(400)
  expect((await getList('?page=0')).statusCode).toBe(400)
  expect((await getList('?seller=2')).statusCode).toBe(400)
})
