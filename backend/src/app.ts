import { readFileSync } from 'node:fs'
import cookie from '@fastify/cookie'
import Fastify, { type FastifyError } from 'fastify'
import { z, ZodError } from 'zod'
import { getBidder } from './auctions/bidder.ts'
import { createAuction, newAuctionSchema, problemWithTimes } from './auctions/create.ts'
import { listAuctions } from './auctions/list.ts'
import { closeLive, live } from './auctions/live.ts'
import { getAuctionView } from './auctions/view.ts'
import { addAuthRoutes } from './auth/routes.ts'
import { getSignedInUserId, NotSignedInError } from './auth/session.ts'
import { arrivalTime } from './bidding/arrival-time.ts'
import { placeBid } from './bidding/place-bid.ts'
import { createBidLimiter } from './rate-limit/bid-limiter.ts'
import { bySignedInUser } from './rate-limit/keys.ts'
import { rateLimit } from './rate-limit/middleware.ts'

const BACKEND_NAME = process.env.BACKEND_NAME ?? `port ${process.env.PORT ?? 3000}`

const paramsSchema = z.object({
  id: z.coerce.number().int().positive(),
})
const bidSchema = z.object({
  amountPaise: z.number().int().positive(),
})
const listQuerySchema = z.object({
  status: z.enum(['all', 'live', 'scheduled', 'ended']).default('all'),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  seller: z.literal('me').optional(),
  bidder: z.literal('me').optional(),
})

/**
 * HTTPS when given a certificate, so Nginx can check it is talking to a real backend.
 * Plain HTTP without one, as in the tests.
 */
function certificateFromEnv() {
  const { TLS_CERT, TLS_KEY } = process.env
  if (!TLS_CERT || !TLS_KEY) return null
  return { cert: readFileSync(TLS_CERT), key: readFileSync(TLS_KEY) }
}

// Tests use this app directly. server.ts starts it for real.
export const app = Fastify({
  logger: process.env.NODE_ENV !== 'test',
  https: certificateFromEnv(),
  // Requests come through Nginx on this computer. Believe the client address it adds in
  // X-Forwarded-For, but only from there: anyone else could put any address in it.
  trustProxy: 'loopback',
})

live.attach(app.server)
// Open live connections would stop the server from closing.
app.addHook('preClose', closeLive)
app.register(cookie, { secret: process.env.SESSION_SECRET! })

// Counted per signed-in user, inside the app, so it works with or without Nginx.
// Shared between backends through Redis when REDIS_URL is set, otherwise per backend.
const bidLimiter = createBidLimiter(app.log)
const bidRateLimit = rateLimit(bidLimiter.limiter, bySignedInUser)
app.addHook('onClose', bidLimiter.close)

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

app.get('/health', (request) => {
  // Says which backend answered, and which client address reached it through Nginx.
  // forwardedFor is every address the request passed through; clientIp is the one we trust.
  return {
    status: 'ok',
    backend: BACKEND_NAME,
    clientIp: request.ip,
    forwardedFor: request.headers['x-forwarded-for'] ?? null,
  }
})

app.get('/api/auctions', (request) => {
  const { status, page, seller, bidder } = listQuerySchema.parse(request.query)
  // Only your own selling and bidding: "me" is the only value, and needs a sign-in.
  return listAuctions({
    filter: status,
    page,
    sellerId: seller ? getSignedInUserId(request) : undefined,
    bidderId: bidder ? getSignedInUserId(request) : undefined,
  })
})

app.post('/api/auctions', async (request, reply) => {
  const sellerId = getSignedInUserId(request)
  const auction = newAuctionSchema.parse(request.body)
  const problem = problemWithTimes(auction)
  if (problem) return reply.code(400).send({ code: 'INVALID_TIMES', message: problem })
  return reply.code(201).send(await createAuction(sellerId, auction))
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

app.post('/api/auctions/:id/bids', { onRequest: bidRateLimit }, async (request, reply) => {
  const { id } = paramsSchema.parse(request.params)
  const bidderId = getSignedInUserId(request)
  const bid = bidSchema.parse(request.body)
  const receivedAt = arrivalTime(request.headers['x-received-at'])
  const result = await placeBid(id, { bidderId, ...bid }, receivedAt)

  if (!result) {
    return reply.code(404).send({ message: 'This auction does not exist.' })
  }
  return result
})
