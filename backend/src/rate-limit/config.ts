import { z } from 'zod'

// A person bids a few times in a busy few seconds at most. A script sends far more.
const bidLimitSchema = z.object({
  BID_RATE_LIMIT: z.coerce.number().int().positive().default(10),
  BID_RATE_WINDOW_SECONDS: z.coerce.number().int().positive().default(10),
})

/**
 * How many bids each signed-in user may place per window, from .env, with defaults.
 * A value that is not a whole number above 0 stops the server from starting, rather than
 * quietly running with no limit.
 */
export function bidLimitFromEnv(env: Record<string, string | undefined> = process.env) {
  const settings = bidLimitSchema.parse(env)
  return { max: settings.BID_RATE_LIMIT, windowMs: settings.BID_RATE_WINDOW_SECONDS * 1000 }
}

const redisSchema = z.object({ REDIS_URL: z.url().optional() })

/**
 * Where Redis is, from .env, or undefined to count in memory only.
 * A value that is not a URL stops the server from starting, rather than quietly counting
 * in memory.
 */
export function redisUrlFromEnv(env: Record<string, string | undefined> = process.env) {
  return redisSchema.parse(env).REDIS_URL
}
