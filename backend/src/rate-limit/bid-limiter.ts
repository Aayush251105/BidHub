import { Redis } from 'ioredis'
import { bidLimitFromEnv, redisUrlFromEnv } from './config.ts'
import { createFixedWindow } from './fixed-window.ts'
import type { Limiter } from './limiter.ts'
import { createRedisWindow } from './redis-window.ts'
import { withFallback, type Log } from './with-fallback.ts'

/**
 * The bid limiter, from .env. With REDIS_URL, all backends share one count in Redis and
 * each falls back to its own count in memory when Redis fails. Without it, memory only.
 * `close` lets the server shut down cleanly.
 */
export function createBidLimiter(log: Log): { limiter: Limiter; close: () => void } {
  const settings = bidLimitFromEnv()
  const inMemory = createFixedWindow(settings)

  const redisUrl = redisUrlFromEnv()
  if (!redisUrl) return { limiter: inMemory, close: () => {} }

  const redis = new Redis(redisUrl, {
    // While Redis is down, fail at once rather than hold bids in a queue until it is back.
    enableOfflineQueue: false,
    maxRetriesPerRequest: 0,
    // A slow Redis counts as a failed one, so a bid never waits more than 100 ms for it.
    commandTimeout: 100,
  })
  // withFallback already logs the switch. Without a listener, ioredis would also print
  // every failed reconnect attempt.
  redis.on('error', () => {})

  return {
    limiter: withFallback(createRedisWindow({ redis, ...settings }), inMemory, log),
    close: () => redis.disconnect(),
  }
}
