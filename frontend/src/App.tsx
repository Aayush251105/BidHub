import { useEffect, useState } from 'react'
import { ApiError, getBidder, logout } from './api.ts'
import { AuctionPage } from './AuctionPage.tsx'
import { LoginPage } from './LoginPage.tsx'
import type { Bidder } from './types.ts'

// The address chooses the auction, such as /auctions/2. Anything else shows auction 1.
const auctionId = Number(location.pathname.match(/^\/auctions\/(\d+)$/)?.[1] ?? 1)

/** Returns null when nobody is signed in. */
async function findBidder() {
  try {
    return await getBidder(auctionId)
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null
    throw error
  }
}

export function App() {
  // undefined while we find out, null when nobody is signed in.
  const [bidder, setBidder] = useState<Bidder | null>()
  const [hasFailed, setHasFailed] = useState(false)

  useEffect(() => {
    findBidder().then(setBidder, () => setHasFailed(true))
  }, [])

  async function handleLogout() {
    await logout()
    setBidder(null)
  }

  if (hasFailed) {
    return <main className="card">The server is not available. Please reload the page.</main>
  }
  if (bidder === undefined) return <main className="card">Loading…</main>
  if (bidder === null) return <LoginPage onLogin={async () => setBidder(await findBidder())} />
  return <AuctionPage auctionId={auctionId} bidder={bidder} onLogout={handleLogout} />
}
