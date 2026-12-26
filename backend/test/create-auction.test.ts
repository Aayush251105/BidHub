/**
 * Tests listing an item for sale.
 *
 * Edge cases:
 * - Only a signed-in user can list an item, and they become its seller.
 * - The description is optional, and an empty one is saved as none.
 * - The start time is in the past, the end is before the start, it runs under a minute,
 *   or over 30 days.
 * - A price of zero, a negative increment, or a name that is too short.
 * - The seller tries to bid on their own auction. Anyone else may.
 */
import { afterAll, beforeEach, expect, test } from 'vitest'
import { app } from '../src/app.ts'
import { hashPassword } from '../src/auth/password.ts'
import { getAuctionView } from '../src/auctions/view.ts'
import { db } from '../src/db/client.ts'
import { auctions, users } from '../src/db/schema.ts'
import { emptyTables } from './sample-data.ts'

const ASHA = 1
const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE

let ashaCookie = ''
let raviCookie = ''

beforeEach(async () => {
  await emptyTables()
  const passwordHash = await hashPassword('secret')
  await db.insert(users).values([
    { username: 'asha', displayName: 'Asha', passwordHash },
    { username: 'ravi', displayName: 'Ravi', passwordHash },
  ])
  ashaCookie = await login('asha')
  raviCookie = await login('ravi')
})
afterAll(async () => {
  await app.close()
  await db.$client.end()
})

async function login(username: string) {
  const response = await app.inject({
    method: 'POST',
    url: '/api/login',
    payload: { username, password: 'secret' },
  })
  return response.cookies[0]!.value
}

const fromNow = (milliseconds: number) => new Date(Date.now() + milliseconds).toISOString()

function validAuction(changes: object = {}) {
  return {
    itemName: 'Brass telescope',
    description: 'Works well.',
    startingPricePaise: 200_000,
    minIncrementPaise: 10_000,
    startsAt: fromNow(0),
    endsAt: fromNow(DAY),
    ...changes,
  }
}

function create(payload: object, cookie: string | null = ashaCookie) {
  return app.inject({
    method: 'POST',
    url: '/api/auctions',
    payload,
    cookies: cookie ? { bidhub_session: cookie } : {},
  })
}

test('a signed-in user lists an item and becomes its seller', async () => {
  const response = await create(validAuction())

  expect(response.statusCode).toBe(201)
  expect(response.json()).toEqual({ id: 1 })
  const view = await getAuctionView(1)
  expect(view).toMatchObject({
    itemName: 'Brass telescope',
    description: 'Works well.',
    sellerId: ASHA,
    status: 'OPEN',
    currentBidPaise: null,
  })
})

test('you must be signed in to list an item', async () => {
  expect((await create(validAuction(), null)).statusCode).toBe(401)
  expect(await db.$count(auctions)).toBe(0)
})

test('the description is optional', async () => {
  await create(validAuction({ description: undefined }))
  await create(validAuction({ description: '   ' }))

  const saved = await db.select({ description: auctions.description }).from(auctions)
  expect(saved).toEqual([{ description: null }, { description: null }])
})

test('times that make no sense are refused', async () => {
  const cases = [
    { startsAt: fromNow(-10 * MINUTE) },
    { startsAt: fromNow(DAY), endsAt: fromNow(0) },
    { endsAt: fromNow(30_000) },
    { endsAt: fromNow(31 * DAY) },
  ]
  for (const times of cases) {
    const response = await create(validAuction(times))
    expect(response.statusCode).toBe(400)
    expect(response.json()).toMatchObject({ code: 'INVALID_TIMES' })
  }
  expect(await db.$count(auctions)).toBe(0)
})

test('prices and names that break the rules are refused', async () => {
  expect((await create(validAuction({ startingPricePaise: 0 }))).statusCode).toBe(400)
  expect((await create(validAuction({ minIncrementPaise: -100 }))).statusCode).toBe(400)
  expect((await create(validAuction({ itemName: 'X' }))).statusCode).toBe(400)
  expect(await db.$count(auctions)).toBe(0)
})

test('the seller cannot bid on their own auction, but others can', async () => {
  await create(validAuction())
  const bid = (cookie: string) =>
    app.inject({
      method: 'POST',
      url: '/api/auctions/1/bids',
      payload: { amountPaise: 200_000 },
      cookies: { bidhub_session: cookie },
    })

  expect((await bid(ashaCookie)).json()).toMatchObject({ status: 'REJECTED', code: 'OWN_AUCTION' })
  expect((await bid(raviCookie)).json()).toEqual({ status: 'ACCEPTED' })
})
