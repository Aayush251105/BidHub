import { eq } from 'drizzle-orm'
import Fastify, { type FastifyError } from 'fastify'
import { z, ZodError } from 'zod'
import { placeBid } from './bidding/place-bid.ts'
import { db } from './db/client.ts'
import { auctions } from './db/schema.ts'

const paramsSchema = z.object({
  id: z.coerce.number().int().positive(),
})
const bidSchema = z.object({
  // Temporary: step 6 takes the bidder from the login instead.
  bidderId: z.number().int().positive(),
  amountPaise: z.number().int().positive(),
})

const app = Fastify({ logger: true })

app.setErrorHandler((error: FastifyError | ZodError, request, reply) => {
  if (error instanceof ZodError) {
    const fields = error.issues.map((issue) => issue.path.join('.') || 'body')
    return reply.code(400).send({ message: `Check these fields: ${fields.join(', ')}.` })
  }
  // Fastify's own complaints about a request, such as broken JSON.
  if (error.statusCode && error.statusCode < 500) {
    return reply.code(error.statusCode).send({ message: error.message })
  }
  // Keep the details in our log. Strangers only learn that something went wrong.
  request.log.error(error)
  return reply.code(500).send({ message: 'Something went wrong. Please try again.' })
})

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
  const bid = bidSchema.parse(request.body)
  const result = await placeBid(id, bid)

  if (!result) {
    return reply.code(404).send({ message: 'This auction does not exist.' })
  }
  return result
})

await app.listen({ port: 3000 })
