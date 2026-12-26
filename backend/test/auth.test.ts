/**
 * Tests signing in, and that the server knows who is really bidding.
 *
 * Edge cases:
 * - A wrong password and an unknown username get exactly the same answer.
 * - The username is typed with capitals and spaces around it.
 * - Someone bids without signing in.
 * - Someone edits their cookie to become another user.
 * - Someone signed in as Ravi sends Asha's id in the bid: it still counts as Ravi's.
 * - The page asks who is signed in: before a bid, after a bid, and for a deleted user.
 * - The list page asks who is signed in, without naming an auction.
 * - Signing out removes the cookie.
 */
import { afterAll, beforeEach, expect, test } from 'vitest'
import { app } from '../src/app.ts'
import { hashPassword } from '../src/auth/password.ts'
import { db } from '../src/db/client.ts'
import { bids, users } from '../src/db/schema.ts'
import { addAuction, emptyTables } from './sample-data.ts'

const ASHA = 1
const RAVI = 2

beforeEach(async () => {
  await emptyTables()
  const passwordHash = await hashPassword('secret')
  await db.insert(users).values([
    { username: 'asha', displayName: 'Asha', passwordHash },
    { username: 'ravi', displayName: 'Ravi', passwordHash },
  ])
  await addAuction()
})
afterAll(async () => {
  await app.close()
  await db.$client.end()
})

function login(username: string, password: string) {
  return app.inject({ method: 'POST', url: '/api/login', payload: { username, password } })
}

function bid(payload: object, sessionCookie?: string) {
  return app.inject({
    method: 'POST',
    url: '/api/auctions/1/bids',
    payload,
    cookies: sessionCookie ? { bidhub_session: sessionCookie } : {},
  })
}

test('the right password signs you in', async () => {
  const response = await login(' Asha ', 'secret')

  expect(response.statusCode).toBe(200)
  expect(response.json()).toEqual({ id: ASHA, displayName: 'Asha' })
  expect(response.cookies[0]).toMatchObject({ name: 'bidhub_session', httpOnly: true })
})

test('a wrong password and an unknown username get the same answer', async () => {
  const wrongPassword = await login('asha', 'wrong')
  const unknownUser = await login('nobody', 'secret')

  expect(wrongPassword.statusCode).toBe(401)
  expect(unknownUser.statusCode).toBe(401)
  expect(unknownUser.json()).toEqual(wrongPassword.json())
})

test('you cannot bid without signing in', async () => {
  const response = await bid({ amountPaise: 100_000 })

  expect(response.statusCode).toBe(401)
  expect(await db.$count(bids)).toBe(0)
})

test('editing the cookie to become someone else does not work', async () => {
  const [cookie] = (await login('ravi', 'secret')).cookies
  const edited = cookie!.value.replace(`${RAVI}.`, `${ASHA}.`)
  expect(edited).not.toBe(cookie!.value)

  expect((await bid({ amountPaise: 100_000 }, edited)).statusCode).toBe(401)
})

test('the bid belongs to the signed-in user, whatever the request claims', async () => {
  const [cookie] = (await login('ravi', 'secret')).cookies

  const response = await bid({ amountPaise: 100_000, bidderId: ASHA }, cookie!.value)

  expect(response.json()).toEqual({ status: 'ACCEPTED' })
  const [saved] = await db.select().from(bids)
  expect(saved!.bidderId).toBe(RAVI)
})

test('the page can ask who is signed in and whether they have bid', async () => {
  const [cookie] = (await login('ravi', 'secret')).cookies
  const askWho = () =>
    app.inject({ url: '/api/auctions/1/me', cookies: { bidhub_session: cookie!.value } })

  expect((await app.inject('/api/auctions/1/me')).statusCode).toBe(401)
  expect((await askWho()).json()).toEqual({ id: RAVI, displayName: 'Ravi', hasBid: false })
  await bid({ amountPaise: 100_000 }, cookie!.value)
  expect((await askWho()).json()).toMatchObject({ hasBid: true })

  await emptyTables()
  expect((await askWho()).statusCode).toBe(401)
})

test('the list page can ask who is signed in, without an auction', async () => {
  const [cookie] = (await login('ravi', 'secret')).cookies
  const askWho = () =>
    app.inject({ url: '/api/me', cookies: { bidhub_session: cookie!.value } })

  expect((await app.inject('/api/me')).statusCode).toBe(401)
  expect((await askWho()).json()).toEqual({ id: RAVI, displayName: 'Ravi' })

  await emptyTables()
  expect((await askWho()).statusCode).toBe(401)
})

test('signing out removes the cookie', async () => {
  const response = await app.inject({ method: 'POST', url: '/api/logout' })

  expect(response.statusCode).toBe(204)
  expect(response.cookies[0]).toMatchObject({ name: 'bidhub_session', value: '' })
})
