import type { Redis } from 'ioredis'
import type { LimitResult } from './limiter.ts'

// Runs inside Redis as one step, so two backends can never both see 9 and both allow
// the 10th request. The window starts at the client's first request, and the key's expiry
// is the window's end, so Redis forgets finished windows by itself.
// Refused requests are counted too, unlike in fixed-window.ts. That changes nothing: the
// expiry is set only on the first request, so they never make the window longer.
const TAKE = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
return {count, redis.call('PTTL', KEYS[1])}
`

/**
 * Fixed window, counted in Redis, so every backend shares one count per client.
 * If Redis cannot be reached, take() fails: falling back is the caller's job.
 */
export function createRedisWindow({
  redis,
  max,
  windowMs,
}: {
  redis: Redis
  max: number
  windowMs: number
}) {
  async function take(key: string): Promise<LimitResult> {
    const [count, msLeft] = (await redis.eval(TAKE, 1, `rate-limit:${key}`, windowMs)) as number[]

    return {
      allowed: count <= max,
      limit: max,
      // The count goes past max once refused requests arrive; the client just sees 0.
      remaining: Math.max(0, max - count),
      // Rounded up, so a refused client is never told to wait 0 seconds.
      resetSeconds: Math.ceil(msLeft / 1000),
    }
  }

  return { take }
}
