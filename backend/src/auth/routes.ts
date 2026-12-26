import { eq } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { db } from '../db/client.ts'
import { users } from '../db/schema.ts'
import { hashPassword, isCorrectPassword } from './password.ts'
import { endSession, getSignedInUserId, NotSignedInError, startSession } from './session.ts'

const loginSchema = z.object({
  username: z.string().trim().toLowerCase(),
  password: z.string(),
})

const signupSchema = z.object({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_]{3,20}$/),
  // Spaces inside are squeezed to one, so "Asha  Kumar" cannot pass as a new name.
  displayName: z
    .string()
    .trim()
    .transform((name) => name.replace(/\s+/g, ' '))
    .pipe(z.string().min(2).max(30)),
  password: z.string().min(8).max(200),
})

/** Which unique rule a failed insert broke, or undefined for any other failure. */
function brokenUniqueRule(error: unknown) {
  // Drizzle wraps the database's error in its own.
  const cause = (error as { cause?: { code?: string; constraint?: string } }).cause ?? error
  const { code, constraint } = cause as { code?: string; constraint?: string }
  return code === '23505' ? constraint : undefined
}

export function addAuthRoutes(app: FastifyInstance) {
  app.post('/api/signup', async (request, reply) => {
    const { username, displayName, password } = signupSchema.parse(request.body)
    try {
      const [user] = await db
        .insert(users)
        .values({ username, displayName, passwordHash: await hashPassword(password) })
        .returning({ id: users.id, displayName: users.displayName })
      startSession(reply, user!.id)
      return reply.code(201).send(user)
    } catch (error) {
      // The database decides, so two people signing up with one name at once cannot both win.
      const rule = brokenUniqueRule(error)
      if (rule === 'users_username_unique') {
        return reply.code(409).send({ code: 'USERNAME_TAKEN', message: 'That username is taken.' })
      }
      if (rule === 'users_display_name_unique') {
        return reply
          .code(409)
          .send({ code: 'DISPLAY_NAME_TAKEN', message: 'That display name is taken.' })
      }
      throw error
    }
  })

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
