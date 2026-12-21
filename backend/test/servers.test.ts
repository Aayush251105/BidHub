/**
 * Tests two real servers sharing one database, as they will behind the load balancer.
 *
 * Edge cases:
 * - A viewer is connected to server B, and the bid is placed through server A: they see it.
 * - The update is over the 8 KB that Postgres can pass on directly: it still arrives.
 *
 * The servers stay up between tests and remember the auctions they have read, so each
 * test uses its own auction id.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { io, type Socket } from 'socket.io-client'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { app } from '../src/app.ts'
import { db } from '../src/db/client.ts'
import { addAuction, addBidders, emptyTables } from './sample-data.ts'

const SERVER_A = 'http://127.0.0.1:3101'
const SERVER_B = 'http://127.0.0.1:3102'

const servers: ChildProcess[] = []
let viewer: Socket

/** Starts `npm run dev`'s server on its own port, with the test database. */
async function startServer(address: string) {
  const port = new URL(address).port
  servers.push(spawn(process.execPath, ['src/server.ts'], { env: { ...process.env, PORT: port } }))
  for (;;) {
    const isUp = await fetch(`${address}/health`).then(
      () => true,
      () => false,
    )
    if (isUp) return
    await delay(100)
  }
}

beforeAll(async () => {
  await app.ready() // to sign cookies with the same secret as the servers
  await Promise.all([startServer(SERVER_A), startServer(SERVER_B)])
}, 20_000)
beforeEach(async () => {
  await emptyTables()
  await addBidders(1)
})
afterAll(async () => {
  viewer?.disconnect()
  servers.forEach((server) => server.kill())
  await app.close()
  await db.$client.end()
})

/** Connects a viewer to server B and collects the updates it receives. */
async function watchOnServerB(auctionId: number) {
  viewer = io(SERVER_B)
  const updates: { currentBidPaise: number | null; itemName: string }[] = []
  viewer.on('auction:update', (update) => updates.push(update))
  await new Promise((resolve) => {
    viewer.on('auction:snapshot', resolve)
    viewer.emit('auction:join', auctionId)
  })
  return updates
}

async function bidOnServerA(auctionId: number) {
  const response = await fetch(`${SERVER_A}/api/auctions/${auctionId}/bids`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      cookie: `bidhub_session=${app.signCookie('1')}`,
    },
    body: JSON.stringify({ amountPaise: 100_000 }),
  })
  return response.json()
}

test('a viewer on server B sees a bid placed through server A', async () => {
  await addAuction()
  const updates = await watchOnServerB(1)

  expect(await bidOnServerA(1)).toEqual({ status: 'ACCEPTED' })
  await expect.poll(() => updates.at(-1)?.currentBidPaise).toBe(100_000)
  viewer.disconnect()
})

test('an update over 8 KB still reaches the other server', async () => {
  // A very long item name makes the update too big for Postgres to pass on directly.
  await addAuction() // takes id 1, which the servers remember from the test above
  await addAuction({ itemName: 'Camera '.repeat(2000) })
  const updates = await watchOnServerB(2)

  await bidOnServerA(2)
  await expect.poll(() => updates.at(-1)?.currentBidPaise).toBe(100_000)
  expect(updates.at(-1)!.itemName.length).toBeGreaterThan(8000)
  viewer.disconnect()
})
