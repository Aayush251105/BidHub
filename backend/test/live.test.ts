/**
 * Tests that everyone watching an auction sees the true price, using real connections.
 *
 * Edge cases:
 * - Someone joins halfway through: they get the current state at once.
 * - A rejected bid sends nothing, because nothing changed.
 * - People watching a different auction are not told.
 * - Many bids at once: the update with the highest version matches the database.
 * - Someone loses their connection and misses a bid: they catch up after rejoining.
 * - Someone sends nonsense instead of an auction id: the server keeps working.
 * - The auction closes: viewers get the final result.
 */
import type { AddressInfo } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import { io, type Socket } from 'socket.io-client'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'vitest'
import { app } from '../src/app.ts'
import { closeDueAuctions } from '../src/auctions/clock.ts'
import type { getAuctionView } from '../src/auctions/view.ts'
import { db } from '../src/db/client.ts'
import { auctions } from '../src/db/schema.ts'
import { addAuction, addBidders, emptyTables } from './sample-data.ts'

type AuctionView = NonNullable<Awaited<ReturnType<typeof getAuctionView>>>

const CAMERA = 1
const GUITAR = 2
const ASHA = 1
const RAVI = 2

let sockets: Socket[] = []

beforeAll(() => app.listen({ port: 0, host: '127.0.0.1' }))
beforeEach(async () => {
  await emptyTables()
  await addBidders(30)
  await addAuction({ itemName: 'Camera' })
  await addAuction({ itemName: 'Guitar' })
})
afterEach(() => {
  sockets.forEach((socket) => socket.disconnect())
  sockets = []
})
afterAll(async () => {
  await app.close()
  await db.$client.end()
})

function connect() {
  const { port } = app.server.address() as AddressInfo
  const socket = io(`http://127.0.0.1:${port}`)
  sockets.push(socket)
  return socket
}

/** Opens a connection, joins the auction and collects every update it receives. */
async function watch(auctionId: number) {
  const socket = connect()
  const updates: AuctionView[] = []
  socket.on('auction:update', (update) => updates.push(update))

  const snapshot = await new Promise<AuctionView>((resolve) => {
    socket.on('auction:snapshot', resolve)
    socket.emit('auction:join', auctionId)
  })
  return { socket, snapshot, updates }
}

async function bid(bidderId: number, amountPaise: number) {
  const response = await app.inject({
    method: 'POST',
    url: `/api/auctions/${CAMERA}/bids`,
    cookies: { bidhub_session: app.signCookie(String(bidderId)) },
    payload: { amountPaise },
  })
  return response.json()
}

test('everyone watching sees an accepted bid', async () => {
  const viewers = [await watch(CAMERA), await watch(CAMERA)]
  await bid(ASHA, 100_000)

  for (const { updates } of viewers) {
    await expect.poll(() => updates).toHaveLength(1)
    expect(updates[0]).toMatchObject({
      currentBidPaise: 100_000,
      leaderName: 'Bidder 1',
      nextMinimumPaise: 110_000,
      recentBids: [{ bidderName: 'Bidder 1', amountPaise: 100_000 }],
    })
  }
})

test('someone who joins later gets the current state, newest bid first', async () => {
  await bid(ASHA, 100_000)
  await bid(RAVI, 120_000)
  const { snapshot } = await watch(CAMERA)

  expect(snapshot).toMatchObject({ currentBidPaise: 120_000, leaderName: 'Bidder 2' })
  expect(snapshot.recentBids.map((recent) => recent.amountPaise)).toEqual([120_000, 100_000])
})

test('a rejected bid and another auction send nothing', async () => {
  const camera = await watch(CAMERA)
  const guitar = await watch(GUITAR)
  await bid(ASHA, 1)
  await bid(ASHA, 100_000)

  await expect.poll(() => camera.updates).toHaveLength(1)
  await delay(50)
  expect(camera.updates).toHaveLength(1)
  expect(guitar.updates).toHaveLength(0)
})

test('after many bids at once, the highest version is the true price', async () => {
  const { updates } = await watch(CAMERA)
  const results = await Promise.all(
    Array.from({ length: 30 }, (_, index) => bid(index + 1, 100_000 + index * 10_000)),
  )
  const accepted = results.filter(({ status }) => status === 'ACCEPTED')

  await expect.poll(() => updates).toHaveLength(accepted.length)
  const latest = updates.reduce((a, b) => (b.version > a.version ? b : a))
  const [saved] = await db.select().from(auctions).orderBy(auctions.id)
  expect(latest.version).toBe(saved!.version)
  expect(latest.currentBidPaise).toBe(saved!.currentBidPaise)
  // Within every single update, the price matches the newest bid in the history.
  for (const update of updates) {
    expect(update.recentBids[0]!.amountPaise).toBe(update.currentBidPaise)
  }
})

test('someone who lost their connection catches up after rejoining', async () => {
  const first = await watch(CAMERA)
  first.socket.disconnect()
  await bid(ASHA, 100_000)
  const second = await watch(CAMERA)

  expect(first.updates).toHaveLength(0)
  expect(second.snapshot).toMatchObject({ currentBidPaise: 100_000 })
})

test('nonsense instead of an auction id does not break the server', async () => {
  const socket = connect()
  for (const nonsense of ['abc', null, { id: 1 }, -1]) socket.emit('auction:join', nonsense)

  expect((await watch(CAMERA)).snapshot.itemName).toBe('Camera')
})

test('viewers are told when the auction closes', async () => {
  await bid(ASHA, 100_000)
  const { updates } = await watch(CAMERA)
  await db.update(auctions).set({ endsAt: new Date() })
  await closeDueAuctions()

  await expect.poll(() => updates.at(-1)).toMatchObject({
    status: 'CLOSED',
    leaderName: 'Bidder 1',
    currentBidPaise: 100_000,
  })
})
