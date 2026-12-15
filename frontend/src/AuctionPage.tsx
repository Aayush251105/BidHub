import { useState } from 'react'
import { BidForm } from './BidForm.tsx'
import { formatRupees, formatTimeLeft } from './format.ts'
import type { Auction, Bidder } from './types.ts'
import { useAuction } from './useAuction.ts'
import { useNow } from './useNow.ts'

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

  const startsIn = new Date(auction.startsAt).getTime() - serverNow
  const endsIn = new Date(auction.endsAt).getTime() - serverNow
  const isOpen = auction.status !== 'CLOSED' && startsIn <= 0 && endsIn > 0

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
        {auction.status === 'CLOSED' && resultText(auction)}
        {auction.status !== 'CLOSED' && startsIn > 0 && `Starts in ${formatTimeLeft(startsIn)}`}
        {isOpen && `Ends in ${formatTimeLeft(endsIn)}`}
        {auction.status !== 'CLOSED' && endsIn <= 0 && 'Bidding has ended. Waiting for the result…'}
      </p>
      <OwnStatus auction={auction} bidderId={bidder.id} hasBid={hasBid} />

      {auction.status !== 'CLOSED' && (
        <BidForm auction={auction} disabled={!isOpen} onAccepted={() => setHasBid(true)} />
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
}

function OwnStatus({ auction, bidderId, hasBid }: OwnStatusProps) {
  const isLeading = auction.leaderId === bidderId

  if (auction.status === 'CLOSED') {
    if (isLeading) return <p className="good">You won!</p>
    return auction.leaderId !== null && <p>You did not win this auction.</p>
  }
  if (isLeading) return <p className="good">You are leading.</p>
  if (hasBid) return <p className="bad">You have been outbid. You can bid again.</p>
  return <p>You have not bid yet.</p>
}
