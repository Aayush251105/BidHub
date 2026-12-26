import type { Status } from './types.ts'

// Must match RESULT_DELAY_MS in the backend's rules.ts.
const RESULT_DELAY_MS = 2000

/** The same rule as the backend, so a page moves on by itself as time passes. */
export function statusAt(auction: { startsAt: string; endsAt: string }, now: number): Status {
  if (now < new Date(auction.startsAt).getTime()) return 'SCHEDULED'
  const end = new Date(auction.endsAt).getTime()
  if (now < end) return 'OPEN'
  if (now < end + RESULT_DELAY_MS) return 'FINALIZING'
  return 'CLOSED'
}

export const STATUS_LABEL: Record<Status, string> = {
  SCHEDULED: 'Scheduled',
  OPEN: 'Live',
  FINALIZING: 'Finalizing',
  CLOSED: 'Ended',
}
