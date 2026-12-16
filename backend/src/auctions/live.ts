import { Server } from 'socket.io'
import { z } from 'zod'
import { getAuctionView } from './view.ts'

const auctionIdSchema = z.coerce.number().int().positive()
const roomFor = (auctionId: number) => `auction:${auctionId}`

/** Only tells people what happened. Bids are placed over HTTP, never through here. */
export const live = new Server()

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

/**
 * Sends the latest saved state to everyone watching. Two updates can arrive in the
 * wrong order, so viewers keep the one with the highest `version`.
 */
export async function sendAuctionUpdate(auctionId: number) {
  const room = roomFor(auctionId)
  if (!live.of('/').adapter.rooms.has(room)) return // nobody is watching

  try {
    live.to(room).emit('auction:update', await getAuctionView(auctionId))
  } catch (error) {
    // The bid is already saved, so a failed message must not look like a failed bid.
    console.error('Could not send a live update', error)
  }
}
