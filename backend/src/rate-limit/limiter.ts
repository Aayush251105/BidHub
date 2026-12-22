/** The answer for one request. The middleware turns it into headers, or a 429. */
export type LimitResult = {
  allowed: boolean
  limit: number
  remaining: number
  /** Seconds until the client's allowance restarts: when to try again if refused. */
  resetSeconds: number
}

/** Any rate-limit algorithm with this shape works with the middleware. */
export type Limiter = {
  /** Counts one request by `key`, if it is allowed. */
  take(key: string): LimitResult
}
