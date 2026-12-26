import type { AuctionSummary, Bidder, BidResult, User } from './types.ts'

/** An answer from the server that says the request failed, with a message to show. */
export class ApiError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

// A normal answer takes a fraction of a second. Without a limit, a lost request would wait forever.
const TIME_LIMIT_MS = 10_000

async function send<Answer>(url: string, options?: RequestInit): Promise<Answer> {
  let response: Response
  try {
    response = await fetch(url, { ...options, signal: AbortSignal.timeout(TIME_LIMIT_MS) })
  } catch {
    // No answer at all: the network failed, or the time limit passed.
    throw new Error('The server did not answer. Please try again.')
  }
  const answer = response.status === 204 ? null : await response.json().catch(() => null)
  if (!response.ok) {
    throw new ApiError(response.status, answer?.message ?? 'The server is not available right now.')
  }
  return answer
}

function post<Answer>(url: string, body: object) {
  return send<Answer>(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export const login = (username: string, password: string) =>
  post('/api/login', { username, password })

export const logout = () => send('/api/logout', { method: 'POST' })

export const getMe = () => send<User>('/api/me')

export const getAuctions = () => send<AuctionSummary[]>('/api/auctions')

export const getBidder = (auctionId: number) => send<Bidder>(`/api/auctions/${auctionId}/me`)

export const placeBid = (auctionId: number, amountPaise: number) =>
  post<BidResult>(`/api/auctions/${auctionId}/bids`, { amountPaise })
