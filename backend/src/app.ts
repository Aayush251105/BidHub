import cookie from '@fastify/cookie'
import Fastify, { type FastifyError } from 'fastify'
import { z, ZodError } from 'zod'
import { getBidder } from './auctions/bidder.ts'
import { live } from './auctions/live.ts'
import { getAuctionView } from './auctions/view.ts'
import { addAuthRoutes } from './auth/routes.ts'
import { getSignedInUserId, NotSignedInError } from './auth/session.ts'
import { placeBid } from './bidding/place-bid.ts'

const paramsSchema = z.object({
  id: z.coerce.number().int().positive(),
})
const bidSchema = z.object({
  amountPaise: z.number().int().positive(),
  // Sending the same key again returns the same answer instead of placing another bid.
  idempotencyKey: z.uuid(),
})

// Tests use this app directly. server.ts starts it for real.
export const app = Fastify({ logger: process.env.NODE_ENV !== 'test' })

live.attach(app.server)
// Open live connections would stop the server from closing. Viewers reconnect to another server.
app.addHook('preClose', async () => {
  live.disconnectSockets(true)
})
app.register(cookie, { secret: process.env.SESSION_SECRET! })

app.setErrorHandler((error: FastifyError | ZodError, request, reply) => {
  if (error instanceof ZodError) {
    const fields = error.issues.map((issue) => issue.path.join('.') || 'body')
    return reply.code(400).send({ message: `Check these fields: ${fields.join(', ')}.` })
  }
  // Fastify's own complaints about a request, such as broken JSON.
  if (error.statusCode && error.statusCode < 500) {
    return reply.code(error.statusCode).send({ code: error.code, message: error.message })
  }
  // Keep the details in our log. Strangers only learn that something went wrong.
  request.log.error(error)
  return reply.code(500).send({ message: 'Something went wrong. Please try again.' })
})

addAuthRoutes(app)

app.get('/health', () => {
  return { status: 'ok' }
})

app.get('/api/auctions/:id', async (request, reply) => {
  const { id } = paramsSchema.parse(request.params)
  const auction = await getAuctionView(id)

  if (!auction) {
    return reply.code(404).send({ message: 'This auction does not exist.' })
  }
  return auction
})

app.get('/api/auctions/:id/me', async (request) => {
  const { id } = paramsSchema.parse(request.params)
  const bidder = await getBidder(id, getSignedInUserId(request))
  // The cookie is genuine, but this user has since been deleted.
  if (!bidder) throw new NotSignedInError()
  return bidder
})

app.post('/api/auctions/:id/bids', async (request, reply) => {
  const { id } = paramsSchema.parse(request.params)
  const bidderId = getSignedInUserId(request)
  const bid = bidSchema.parse(request.body)
  const result = await placeBid(id, { bidderId, ...bid })

  if (!result) {
    return reply.code(404).send({ message: 'This auction does not exist.' })
  }
  return result
})
