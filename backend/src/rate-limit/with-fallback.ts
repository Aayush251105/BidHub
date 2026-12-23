import type { Limiter } from './limiter.ts'

export type Log ={ warn(message: string): void; info(message: string): void }

/**
 * Uses `primary` (Redis), and `backup` (memory) for any request where primary fails.
 * A broken shared counter then never stops bids, and limits still apply on each server.
 * Logs once when the switch happens and once when primary is back, not on every request.
 */
export function withFallback(primary: Limiter, backup: Limiter, log: Log): Limiter {
  let usingBackup = false

  return {
    async take(key) {
      try {
        const result = await primary.take(key)
        if (usingBackup) {
          usingBackup = false
          log.info('Rate limit: shared counter is back, using it again')
        }
        return result
      } catch (error) {
        if (!usingBackup) {
          usingBackup = true
          log.warn(`Rate limit: shared counter failed (${(error as Error).message}), counting in memory`)
        }
        return backup.take(key)
      }
    },
  }
}
