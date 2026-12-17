import { useState } from 'react'
import { BidForm } from './BidForm.tsx'
import { formatRupees, formatTimeLeft } from './format.ts'
import type { Auction, Bidder } from './types.ts'
import { useAuction } from './useAuction.ts'
import { useNow } from './useNow.ts'

// Must match RESULT_DELAY_MS in the backend's rules.ts.
const RESULT_DELAY_MS = 2000

type Status = 'SCHEDULED' | 'OPEN' | 'FINALIZING' | 'CLOSED'

/** The same rule as the backend, so the page moves on by itself as time passes. */
function statusAt(auction: Auction, serverNow: number): Status {
  if (serverNow < new Date(auction.startsAt).getTime()) return 'SCHEDULED'
  const end = new Date(auction.endsAt).getTime()
  if (serverNow < end) return 'OPEN'
  if (serverNow < end + RESULT_DELAY_MS) return 'FINALIZING'
  return 'CLOSED'
}

interface Props {
  auctionId: number
  bidder: Bidder
  onLogout: () => void
}

export function AuctionPage({ auctionId, bidder, onLogout }: Props) {
  const { auction, isConnected, clockOffset } = useAuction(auctionId)
  const [hasBid, setHasBid] = useState(bidder.hasBid)
  const serverNow = useNow() + clockOffset

  if (auction === undefined) return <main className="card">Loading…</main>
  if (auction === null) return <main className="card">This auction does not exist.</main>

  // Covers a bid placed from another tab.
  if (auction.leaderId === bidder.id && !hasBid) setHasBid(true)

  const status = statusAt(auction, serverNow)
  const startsIn = new Date(auction.startsAt).getTime() - serverNow
  const endsIn = new Date(auction.endsAt).getTime() - serverNow

  return (
    <main className="card">
      <header>
        <strong>BidHub</strong>
        <span>
          {bidder.displayName} <button onClick={onLogout}>Sign out</button>
        </span>
      </header>

      {!isConnected && (
        <p className="bad" role="alert">
          Connection lost. The price may be out of date. Reconnecting…
        </p>
      )}

      <h1>{auction.itemName}</h1>
      <p className="price">{formatRupees(auction.currentBidPaise ?? auction.startingPricePaise)}</p>
      <p>{auction.leaderName ? `Highest bid, by ${auction.leaderName}` : 'Starting price, no bids yet'}</p>

      <p className="time">
        {status === 'SCHEDULED' && `Starts in ${formatTimeLeft(startsIn)}`}
        {status === 'OPEN' && `Ends in ${formatTimeLeft(endsIn)}`}
        {status === 'FINALIZING' && 'Bidding has ended. Confirming the result…'}
        {status === 'CLOSED' && resultText(auction)}
      </p>
      <OwnStatus
        auction={auction}
        bidderId={bidder.id}
        hasBid={hasBid}
        isClosed={status === 'CLOSED'}
      />

      {status !== 'CLOSED' && (
        <BidForm auction={auction} disabled={status !== 'OPEN'} onAccepted={() => setHasBid(true)} />
      )}

      <h2>Latest bids</h2>
      {auction.recentBids.length === 0 && <p>No bids yet.</p>}
      <ol>
        {auction.recentBids.map((bid) => (
          <li key={bid.id}>
            <span>{bid.bidderName}</span>
            <span>{formatRupees(bid.amountPaise)}</span>
            <time dateTime={bid.createdAt}>{new Date(bid.createdAt).toLocaleTimeString()}</time>
          </li>
        ))}
      </ol>
    </main>
  )
}

function resultText(auction: Auction) {
  return auction.currentBidPaise === null
    ? 'Ended with no bids'
    : `Sold to ${auction.leaderName} for ${formatRupees(auction.currentBidPaise)}`
}

interface OwnStatusProps {
  auction: Auction
  bidderId: number
  hasBid: boolean
  isClosed: boolean
}

function OwnStatus({ auction, bidderId, hasBid, isClosed }: OwnStatusProps) {
  const isLeading = auction.leaderId === bidderId

  if (isClosed) {
    if (isLeading) return <p className="good">You won!</p>
    return auction.leaderId !== null && <p>You did not win this auction.</p>
  }
  if (isLeading) return <p className="good">You are leading.</p>
  if (hasBid) return <p className="bad">You have been outbid. You can bid again.</p>
  return <p>You have not bid yet.</p>
}
