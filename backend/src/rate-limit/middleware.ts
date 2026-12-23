import type { FastifyReply, FastifyRequest } from 'fastify'
import type { Limiter } from './limiter.ts'

/** Says who a request is counted against, or null to let it through uncounted. */
type KeyOf = (request: FastifyRequest) => string | null

/**
 * Builds an onRequest hook that limits how often each client may call a route.
 * It runs before the body is read, so a refused request costs almost nothing.
 *
 * Every counted answer says where the client stands (RateLimit-* headers), so a polite
 * client can slow down before being refused. A refused one gets 429 and Retry-After.
 */
export function rateLimit(limiter: Limiter, keyOf: KeyOf) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const key = keyOf(request)
    if (key === null) return

    // Waits only for a limiter that answers later; an instant answer passes straight through.
    const result = await limiter.take(key)
    reply.header('RateLimit-Limit', result.limit)
    reply.header('RateLimit-Remaining', result.remaining)
    reply.header('RateLimit-Reset', result.resetSeconds)
    if (result.allowed) return

    // Sending here ends the request: the route never runs.
    return reply
      .code(429)
      .header('Retry-After', result.resetSeconds)
      .send({
        code: 'RATE_LIMITED',
        message: `Too many requests. Please try again in ${result.resetSeconds} seconds.`,
      })
  }
}
