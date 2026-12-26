import { useEffect, useState } from 'react'
import { getAuctions, type ListQuery } from './api.ts'
import { formatRupees, formatWhen } from './format.ts'
import { Link } from './Link.tsx'
import { STATUS_LABEL, statusAt } from './status.ts'
import type { AuctionPage, AuctionSummary, ListFilter, Status, User } from './types.ts'
import { useNow } from './useNow.ts'

const FILTERS: { key: ListFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'live', label: 'Live' },
  { key: 'scheduled', label: 'Scheduled' },
  { key: 'ended', label: 'Ended' },
]

type Scope = ListQuery['scope']

const HEADINGS: Record<Scope, { title: string; accent: string; text: string }> = {
  all: {
    title: 'Find something worth',
    accent: 'bidding on.',
    text: 'Each auction sells one item with a fixed end time. The highest accepted bid at the deadline wins.',
  },
  bids: {
    title: 'Auctions you’ve',
    accent: 'bid on.',
    text: 'Live ones show whether you’re leading. Ended ones show whether you won.',
  },
  mine: {
    title: 'Items you’re',
    accent: 'selling.',
    text: 'You cannot bid on your own auctions. Open one to watch its bids arrive live.',
  },
}

const EMPTY: Record<Scope, { text: string; link: string; linkText: string }> = {
  all: { text: 'No auctions here right now.', link: '/sell', linkText: 'Sell an item' },
  bids: { text: 'You haven’t bid on anything here yet.', link: '/', linkText: 'Browse auctions' },
  mine: { text: 'You haven’t listed anything here yet.', link: '/sell', linkText: 'Sell an item' },
}

export function AuctionListPage({ scope, user }: { scope: Scope; user: User }) {
  const [filter, setFilter] = useState<ListFilter>('all')
  const [page, setPage] = useState(1)
  // undefined until the first page arrives. Later pages replace it when they arrive.
  const [data, setData] = useState<AuctionPage>()
  const [error, setError] = useState('')
  // Statuses change with time, so check once a second. There are no countdowns to keep smooth.
  const now = useNow(1000)

  useEffect(() => {
    let isCurrent = true
    getAuctions({ status: filter, page, scope }).then(
      (answer) => isCurrent && setData(answer),
      (failure: Error) => isCurrent && setError(failure.message),
    )
    // A slow answer for a filter or page we have since left must not replace a newer one.
    return () => {
      isCurrent = false
    }
  }, [filter, page, scope])

  function choose(next: ListFilter) {
    setFilter(next)
    setPage(1)
  }

  if (error) return <p className="page-message">{error}</p>
  if (!data) return <p className="page-message">Loading…</p>

  const heading = HEADINGS[scope]
  const empty = EMPTY[scope]
  const pageCount = Math.max(1, Math.ceil(data.counts[filter] / data.pageSize))
  const eyebrow =
    scope === 'all'
      ? `${data.counts.live} ${data.counts.live === 1 ? 'auction' : 'auctions'} live right now`
      : `${data.counts.all} ${data.counts.all === 1 ? 'auction' : 'auctions'}`

  return (
    <main className="page">
      <section className="hero">
        <div className="hero-text">
          <span className="eyebrow">{eyebrow}</span>
          <h1>
            {heading.title} <span className="accent">{heading.accent}</span>
          </h1>
          <p>{heading.text}</p>
        </div>
        <div className="tabs" role="group" aria-label="Show auctions">
          {FILTERS.map(({ key, label }) => (
            <button
              type="button"
              key={key}
              className="tab"
              aria-pressed={filter === key}
              onClick={() => choose(key)}
            >
              {label}
              <span className="tab-count">{data.counts[key]}</span>
            </button>
          ))}
        </div>
      </section>

      {data.auctions.length === 0 ? (
        <p className="empty">
          {empty.text} <Link href={empty.link}>{empty.linkText}</Link>
        </p>
      ) : (
        <div className="card-grid">
          {data.auctions.map((auction) => (
            <AuctionCard
              key={auction.id}
              auction={auction}
              now={now}
              userId={scope === 'bids' ? user.id : undefined}
            />
          ))}
        </div>
      )}

      {pageCount > 1 && (
        <nav className="pager" aria-label="Pages">
          <button
            type="button"
            className="pager-button"
            disabled={page <= 1}
            onClick={() => {
              setPage(page - 1)
              scrollTo(0, 0)
            }}
          >
            Previous
          </button>
          <span className="muted small">
            Page {page} of {pageCount}
          </span>
          <button
            type="button"
            className="pager-button"
            disabled={page >= pageCount}
            onClick={() => {
              setPage(page + 1)
              scrollTo(0, 0)
            }}
          >
            Next
          </button>
        </nav>
      )}
    </main>
  )
}

interface CardProps {
  auction: AuctionSummary
  now: number
  /** Given on "My bids", to say whether you lead or won. */
  userId?: number
}

function AuctionCard({ auction, now, userId }: CardProps) {
  // The server's status was right when the page loaded. Keep it right as time passes.
  const status = statusAt(auction, now)
  const { currentBidPaise, leaderName } = auction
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
        {userId !== undefined && <YourPosition auction={auction} status={status} userId={userId} />}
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

/** On "My bids": leading or outbid while it runs, won or lost once it ends. */
function YourPosition({ auction, status, userId }: { auction: AuctionSummary; status: Status; userId: number }) {
  const isLeading = auction.leaderId === userId
  const isClosed = status === 'CLOSED'
  const text = isClosed ? (isLeading ? 'You won' : 'You lost') : isLeading ? 'You’re leading' : 'Outbid'
  return <span className={`position ${isLeading ? 'good' : 'bad'}`}>{text}</span>
}

export function StatusPill({ status }: { status: Status }) {
  return (
    <span className={`pill pill-${status.toLowerCase()}`}>
      <span className="dot" />
      {STATUS_LABEL[status]}
    </span>
  )
}
