/**
 * Tests that a server being stopped finishes its work, so it can be taken away safely.
 *
 * Edge cases:
 * - A bid is being saved when the server is told to stop: it is still saved and answered.
 * - Someone is watching: their connection drops in a way that makes the page reconnect.
 * - A new request after stopping is refused, so the load balancer sends it elsewhere.
 */
import { randomUUID } from 'node:crypto'
import type { AddressInfo } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import { io } from 'socket.io-client'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import { app } from '../src/app.ts'
import { db } from '../src/db/client.ts'
import { addAuction, addBidders, emptyTables } from './sample-data.ts'

let address = ''

beforeAll(async () => {
  await emptyTables()
  await addBidders(1)
  await addAuction()
  await app.listen({ port: 0, host: '127.0.0.1' })
  address = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`
})
afterAll(() => db.$client.end())

test('stopping finishes the bid in progress, disconnects viewers and refuses new requests', async () => {
  const viewer = io(address)
  await new Promise<void>((resolve) => viewer.on('connect', () => resolve()))
  const disconnected = new Promise((resolve) => viewer.on('disconnect', resolve))
  const reconnecting = new Promise((resolve) => viewer.io.on('reconnect_attempt', resolve))

  // Slow down saving, so the bid is still in progress when the server is told to stop.
  const originalTransaction = db.transaction.bind(db)
  vi.spyOn(db, 'transaction').mockImplementationOnce(async (work) => {
    await delay(300)
    return originalTransaction(work)
  })
  const bid = fetch(`${address}/api/auctions/1/bids`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      cookie: `bidhub_session=${app.signCookie('1')}`,
    },
    body: JSON.stringify({ amountPaise: 100_000, idempotencyKey: randomUUID() }),
  })
  await delay(50)

  // Not awaited: a connection kept open for reuse can keep it waiting for a minute.
  void app.close()

  // "transport close" makes the page reconnect. "io server disconnect" would not.
  expect(await disconnected).toBe('transport close')
  await reconnecting
  viewer.disconnect() // stop it from trying again
  expect(await (await bid).json()).toEqual({ status: 'ACCEPTED' })
  // Refused outright, or answered "503 unavailable" on a connection that was already open.
  const answer = await fetch(`${address}/health`).then(
    (response) => response.status,
    () => 'refused',
  )
  expect([503, 'refused']).toContain(answer)
})
