import { createAdapter } from '@socket.io/postgres-adapter'
import { Pool } from 'pg'
import { Server } from 'socket.io'
import { z } from 'zod'
import { rememberAuction } from '../bidding/last-seen.ts'
import type { auctions } from '../db/schema.ts'
import { getAuctionView } from './view.ts'

type Auction = typeof auctions.$inferSelect

const auctionIdSchema = z.coerce.number().int().positive()
const roomFor = (auctionId: number) => `auction:${auctionId}`

// Its own small pool, because the adapter keeps one connection open all the time to listen.
const adapterPool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 })

/**
 * Only tells people what happened. Bids are placed over HTTP, never through here.
 * Each server passes its messages to the others through Postgres, so every viewer
 * hears every change, whichever server they are connected to.
 */
export const live = new Server({ adapter: createAdapter(adapterPool) })

live.on('connection', (socket) => {
  socket.on('auction:join', async (input: unknown) => {
    const auctionId = auctionIdSchema.safeParse(input)
    if (!auctionId.success) return

    try {
      // Join before reading, so a bid accepted in between is not missed.
      await socket.join(roomFor(auctionId.data))
      socket.emit('auction:snapshot', await getAuctionView(auctionId.data))
    } catch (error) {
      console.error('Could not send the auction to a new viewer', error)
    }
  })
})

// Another server saved a bid. Its message came as JSON, so the times arrive as text.
live.on('auction:saved', (auction: Auction) => {
  rememberAuction({
    ...auction,
    startsAt: new Date(auction.startsAt),
    endsAt: new Date(auction.endsAt),
    leaderReceivedAt: auction.leaderReceivedAt && new Date(auction.leaderReceivedAt),
  })
})

/**
 * Tells the other servers an auction's new price, so their early check knows it too.
 * Viewers' updates cannot be used for this: a server passes those on without reading them.
 */
export function shareAuction(auction: Auction) {
  live.serverSideEmit('auction:saved', auction)
}

/**
 * Sends the latest saved state to everyone watching. Two updates can arrive in the
 * wrong order, so viewers keep the one with the highest `version`.
 */
export async function sendAuctionUpdate(auctionId: number) {
  // Always sent: the viewers may all be connected to other servers.
  try {
    live.to(roomFor(auctionId)).emit('auction:update', await getAuctionView(auctionId))
  } catch (error) {
    // The bid is already saved, so a failed message must not look like a failed bid.
    console.error('Could not send a live update', error)
  }
}

/** Drops the viewers' connections, so they reconnect to another server, and stops listening. */
export async function closeLive() {
  // Closing the connections, not disconnecting the viewers: a page that is told
  // "you are disconnected" on purpose does not try to reconnect.
  live.engine.close()
  live.of('/').adapter.close()
  await adapterPool.end()
}
