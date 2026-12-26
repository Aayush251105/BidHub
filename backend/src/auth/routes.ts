import { eq } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { db } from '../db/client.ts'
import { users } from '../db/schema.ts'
import { isCorrectPassword } from './password.ts'
import { endSession, getSignedInUserId, NotSignedInError, startSession } from './session.ts'

const loginSchema = z.object({
  username: z.string().trim().toLowerCase(),
  password: z.string(),
})

export function addAuthRoutes(app: FastifyInstance) {
  app.post('/api/login', async (request, reply) => {
    const { username, password } = loginSchema.parse(request.body)
    const [user] = await db.select().from(users).where(eq(users.username, username))

    // One answer for both mistakes, so nobody can find out which usernames exist.
    if (!user || !(await isCorrectPassword(password, user.passwordHash))) {
      return reply
        .code(401)
        .send({ code: 'INVALID_CREDENTIALS', message: 'Wrong username or password.' })
    }

    startSession(reply, user.id)
    return { id: user.id, displayName: user.displayName }
  })

  app.get('/api/me', async (request) => {
    const [user] = await db
      .select({ id: users.id, displayName: users.displayName })
      .from(users)
      .where(eq(users.id, getSignedInUserId(request)))
    // The cookie is genuine, but this user has since been deleted.
    if (!user) throw new NotSignedInError()
    return user
  })

  app.post('/api/logout', (_request, reply) => {
    endSession(reply)
    return reply.code(204).send()
  })
}
