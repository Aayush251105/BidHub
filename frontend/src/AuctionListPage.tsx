import { useEffect, useState } from 'react'
import { getAuctions } from './api.ts'
import { formatRupees, formatWhen } from './format.ts'
import { Link } from './Link.tsx'
import { STATUS_LABEL, statusAt } from './status.ts'
import type { AuctionSummary, Status } from './types.ts'
import { useNow } from './useNow.ts'

type Filter = 'ALL' | 'LIVE' | 'SCHEDULED' | 'ENDED'

const FILTERS: { key: Filter; label: string; statuses: Status[] }[] = [
  { key: 'ALL', label: 'All', statuses: ['OPEN', 'FINALIZING', 'SCHEDULED', 'CLOSED'] },
  { key: 'LIVE', label: 'Live', statuses: ['OPEN', 'FINALIZING'] },
  { key: 'SCHEDULED', label: 'Scheduled', statuses: ['SCHEDULED'] },
  { key: 'ENDED', label: 'Ended', statuses: ['CLOSED'] },
]

// Live auctions first. Within each status, the server's order: the soonest to end first.
const ORDER: Status[] = ['OPEN', 'FINALIZING', 'SCHEDULED', 'CLOSED']

export function AuctionListPage() {
  // undefined while loading.
  const [auctions, setAuctions] = useState<AuctionSummary[]>()
  const [error, setError] = useState('')
  const [filter, setFilter] = useState<Filter>('ALL')
  // Statuses change with time, so check once a second. There are no countdowns to keep smooth.
  const now = useNow(1000)

  useEffect(() => {
    getAuctions().then(setAuctions, (failure: Error) => setError(failure.message))
  }, [])

  if (error) return <p className="page-message">{error}</p>
  if (!auctions) return <p className="page-message">Loading…</p>

  const withStatus = auctions
    .map((auction) => ({ ...auction, status: statusAt(auction, now) }))
    .sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status))
  const countFor = (key: Filter) =>
    withStatus.filter((a) => FILTERS.find((f) => f.key === key)!.statuses.includes(a.status))
      .length
  const shown = withStatus.filter((a) =>
    FILTERS.find((f) => f.key === filter)!.statuses.includes(a.status),
  )
  const liveCount = countFor('LIVE')

  return (
    <main className="page">
      <section className="hero">
        <div className="hero-text">
          <span className="eyebrow">
            {liveCount === 1 ? '1 auction live right now' : `${liveCount} auctions live right now`}
          </span>
          <h1>
            Find something worth <span className="accent">bidding on.</span>
          </h1>
          <p>
            Each auction sells one item with a fixed end time. The highest accepted bid at the
            deadline wins.
          </p>
        </div>
        <div className="tabs" role="group" aria-label="Show auctions">
          {FILTERS.map(({ key, label }) => (
            <button
              type="button"
              key={key}
              className="tab"
              aria-pressed={filter === key}
              onClick={() => setFilter(key)}
            >
              {label}
              <span className="tab-count">{countFor(key)}</span>
            </button>
          ))}
        </div>
      </section>

      {shown.length === 0 ? (
        <p className="empty">No auctions here right now.</p>
      ) : (
        <div className="card-grid">
          {shown.map((auction) => (
            <AuctionCard key={auction.id} auction={auction} now={now} />
          ))}
        </div>
      )}
    </main>
  )
}

function AuctionCard({ auction, now }: { auction: AuctionSummary; now: number }) {
  const { status, currentBidPaise, leaderName } = auction
  const hasBids = currentBidPaise !== null

  let meta: string, priceLabel: string, timeLabel: string, time: string
  if (status === 'SCHEDULED') {
    meta = 'Bidding not open yet'
    priceLabel = 'Starting price'
    timeLabel = 'Opens'
    time = auction.startsAt
  } else if (status === 'CLOSED') {
    meta = leaderName ? `Sold to ${leaderName}` : 'Ended with no bids'
    priceLabel = hasBids ? 'Final price' : 'Starting price'
    timeLabel = 'Closed'
    time = auction.endsAt
  } else {
    meta = `Min increment ${formatRupees(auction.minIncrementPaise)}`
    priceLabel = hasBids ? 'Current bid' : 'Starting price'
    timeLabel = 'Ends'
    time = auction.endsAt
  }

  return (
    <Link href={`/auctions/${auction.id}`} className="auction-card">
      <div className={`tile ${status === 'OPEN' ? '' : 'tile-muted'}`}>
        <span className="tile-letter" aria-hidden="true">
          {auction.itemName[0]}
        </span>
        <StatusPill status={status} />
      </div>
      <div className="card-title">
        <span className="card-name">{auction.itemName}</span>
        <span className="muted small">{meta}</span>
      </div>
      <div className="card-footer">
        <div>
          <span className="label">{priceLabel}</span>
          <span className="card-price">{formatRupees(currentBidPaise ?? auction.startingPricePaise)}</span>
        </div>
        <div className="align-end">
          <span className="label">{timeLabel}</span>
          <span className="card-time">{formatWhen(time, now)}</span>
        </div>
      </div>
    </Link>
  )
}

export function StatusPill({ status }: { status: Status }) {
  return (
    <span className={`pill pill-${status.toLowerCase()}`}>
      <span className="dot" />
      {STATUS_LABEL[status]}
    </span>
  )
}
