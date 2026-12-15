import cookie from '@fastify/cookie'
import { eq } from 'drizzle-orm'
import Fastify, { type FastifyError } from 'fastify'
import { z, ZodError } from 'zod'
import { addAuthRoutes } from './auth/routes.ts'
import { getSignedInUserId } from './auth/session.ts'
import { placeBid } from './bidding/place-bid.ts'
import { db } from './db/client.ts'
import { auctions } from './db/schema.ts'

const paramsSchema = z.object({
  id: z.coerce.number().int().positive(),
})
const bidSchema = z.object({
  amountPaise: z.number().int().positive(),
})

// Tests use this app directly. server.ts starts it for real.
export const app = Fastify({ logger: process.env.NODE_ENV !== 'test' })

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
  const [auction] = await db.select().from(auctions).where(eq(auctions.id, id))

  if (!auction) {
    return reply.code(404).send({ message: 'This auction does not exist.' })
  }
  return auction
})

app.post('/api/auctions/:id/bids', async (request, reply) => {
  const { id } = paramsSchema.parse(request.params)
  const bidderId = getSignedInUserId(request)
  const { amountPaise } = bidSchema.parse(request.body)
  const result = await placeBid(id, { bidderId, amountPaise })

  if (!result) {
    return reply.code(404).send({ message: 'This auction does not exist.' })
  }
  return result
})
