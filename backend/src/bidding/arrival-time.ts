/** Nginx waits 6 seconds for each of the three backends before giving up, so 30 is plenty. */
const OLDEST_MS = 30_000

/**
 * When the bid reached Nginx, from the X-Received-At header it adds, in seconds such as
 * "1797686342.647". A copy resent to another backend keeps that time, so a bid delayed by a
 * failing backend is still judged by when it really arrived.
 *
 * Without a believable header, the bid arrived now: tests talk to a backend directly, and
 * only Nginx can reach the backends (they listen on 127.0.0.1), so a strange value is a
 * mistake rather than something to trust.
 */
export function arrivalTime(header: string | string[] | undefined, now = new Date()) {
  if (typeof header !== 'string') return now
  const sentAt = Number(header) * 1000
  const age = now.getTime() - sentAt
  if (!Number.isFinite(age) || age < 0 || age > OLDEST_MS) return now
  return new Date(sentAt)
}
