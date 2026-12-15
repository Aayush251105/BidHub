import { eq } from 'drizzle-orm'
import Fastify from 'fastify'
import { db } from './db/client.ts'
import { auctions } from './db/schema.ts'

const app = Fastify({ logger: true })

app.get('/health', () => {
  return { status: 'ok' }
})

app.get<{ Params: { id: string } }>('/api/auctions/:id', async (request, reply) => {
  const auctionId = Number(request.params.id)
  const [auction] = await db.select().from(auctions).where(eq(auctions.id, auctionId))

  if (!auction) {
    return reply.code(404).send({ message: 'This auction does not exist.' })
  }
  return auction
})

await app.listen({ port: 3000 })
