/**
 * Tests signing up, and that display names are unique.
 *
 * Edge cases:
 * - Signing up signs you in straight away.
 * - The username is typed with capitals and spaces around it.
 * - The username, or the display name, is already taken.
 * - A display name that differs only in capitals, or in spaces inside, counts as taken.
 * - Two people sign up with the same display name at the same moment: exactly one gets it.
 * - A username with symbols, a short password, or a one-letter display name is refused.
 * - The password is never stored as typed.
 */
import { afterAll, beforeEach, expect, test } from 'vitest'
import { app } from '../src/app.ts'
import { db } from '../src/db/client.ts'
import { users } from '../src/db/schema.ts'
import { emptyTables } from './sample-data.ts'

beforeEach(() => emptyTables())
afterAll(async () => {
  await app.close()
  await db.$client.end()
})

function signup(username: string, displayName: string, password = 'long enough') {
  return app.inject({
    method: 'POST',
    url: '/api/signup',
    payload: { username, displayName, password },
  })
}

test('signing up creates the user and signs them in', async () => {
  const response = await signup(' Kiran_7 ', ' Kiran Das ')

  expect(response.statusCode).toBe(201)
  expect(response.json()).toEqual({ id: 1, displayName: 'Kiran Das' })

  const me = await app.inject({
    url: '/api/me',
    cookies: { bidhub_session: response.cookies[0]!.value },
  })
  expect(me.json()).toEqual({ id: 1, displayName: 'Kiran Das' })

  const [saved] = await db.select().from(users)
  expect(saved!.username).toBe('kiran_7')
  expect(saved!.passwordHash).not.toContain('long enough')
})

test('the new user can sign in with their password', async () => {
  await signup('kiran', 'Kiran')

  const login = await app.inject({
    method: 'POST',
    url: '/api/login',
    payload: { username: 'kiran', password: 'long enough' },
  })
  expect(login.statusCode).toBe(200)
})

test('a username that is taken is refused', async () => {
  await signup('kiran', 'Kiran')

  const response = await signup('KIRAN', 'Someone else')

  expect(response.statusCode).toBe(409)
  expect(response.json()).toMatchObject({ code: 'USERNAME_TAKEN' })
})

test('a display name that is taken is refused, whatever the capitals and spaces', async () => {
  await signup('kiran', 'Kiran Das')

  for (const [index, name] of ['Kiran Das', 'kiran das', 'KIRAN  DAS'].entries()) {
    const response = await signup(`other${index}`, name)
    expect(response.statusCode).toBe(409)
    expect(response.json()).toMatchObject({ code: 'DISPLAY_NAME_TAKEN' })
  }
  expect(await db.$count(users)).toBe(1)
})

test('two people asking for one display name at once: exactly one gets it', async () => {
  const answers = await Promise.all(
    Array.from({ length: 5 }, (_, index) => signup(`person${index}`, 'Same Name')),
  )

  expect(answers.filter((answer) => answer.statusCode === 201)).toHaveLength(1)
  expect(answers.filter((answer) => answer.statusCode === 409)).toHaveLength(4)
})

test('fields that break the rules are refused', async () => {
  expect((await signup('no spaces!', 'Kiran')).statusCode).toBe(400)
  expect((await signup('ab', 'Kiran')).statusCode).toBe(400)
  expect((await signup('kiran', 'K')).statusCode).toBe(400)
  expect((await signup('kiran', 'Kiran', 'short')).statusCode).toBe(400)
  expect(await db.$count(users)).toBe(0)
})
