import type { FastifyRequest } from 'fastify'
import { getSignedInUserId, NotSignedInError } from '../auth/session.ts'

/**
 * Counts each signed-in user separately, from their signed cookie, which nobody can fake.
 * Returns null without a valid cookie: the route itself answers 401, and nobody can use
 * up a real user's allowance without their cookie.
 */
export function bySignedInUser(request: FastifyRequest) {
  try {
    return `user:${getSignedInUserId(request)}`
  } catch (error) {
    if (error instanceof NotSignedInError) return null
    throw error
  }
}
