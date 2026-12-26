import type { AuctionPage, Bidder, BidResult, ListFilter, NewAuction, User } from './types.ts'

/** An answer from the server that says the request failed, with a message to show. */
export class ApiError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** Sent on window when the sign-in has run out, so the app can show the sign-in page. */
export const SIGNED_OUT_EVENT = 'bidhub:signed-out'

// These answer 401 as part of their normal job: nobody is signed in yet, or a wrong password.
const EXPECTS_401 = ['/api/me', '/api/login', '/api/signup']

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
    if (response.status === 401 && !EXPECTS_401.includes(url)) {
      dispatchEvent(new Event(SIGNED_OUT_EVENT))
    }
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
  post<User>('/api/login', { username, password })

export const signup = (username: string, displayName: string, password: string) =>
  post<User>('/api/signup', { username, displayName, password })

export const logout = () => send('/api/logout', { method: 'POST' })

export const getMe = () => send<User>('/api/me')

export interface ListQuery {
  status: ListFilter
  page: number
  /** Only your own auctions, or only the ones you bid on. */
  scope: 'all' | 'mine' | 'bids'
}

export function getAuctions({ status, page, scope }: ListQuery) {
  const query = new URLSearchParams({ status, page: String(page) })
  if (scope === 'mine') query.set('seller', 'me')
  if (scope === 'bids') query.set('bidder', 'me')
  return send<AuctionPage>(`/api/auctions?${query}`)
}

export const createAuction = (auction: NewAuction) => post<{ id: number }>('/api/auctions', auction)

export const getBidder = (auctionId: number) => send<Bidder>(`/api/auctions/${auctionId}/me`)

export const placeBid = (auctionId: number, amountPaise: number) =>
  post<BidResult>(`/api/auctions/${auctionId}/bids`, { amountPaise })
