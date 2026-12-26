import { useEffect, useState, type ReactNode } from 'react'
import { getBidder } from './api.ts'
import { NotFound } from './NotFound.tsx'
import { StatusPill } from './AuctionListPage.tsx'
import { BidForm } from './BidForm.tsx'
import { BidHistory } from './BidHistory.tsx'
import { formatRupees, formatWhen, timeLeftParts } from './format.ts'
import { Header } from './Header.tsx'
import { ArrowIcon } from './icons.tsx'
import { Link } from './Link.tsx'
import { statusAt } from './status.ts'
import type { Auction, Status, User } from './types.ts'
import { useAuction } from './useAuction.ts'
import { useNow } from './useNow.ts'

interface Props {
  auctionId: number
  user: User
  onLogout: () => void
}

export function AuctionPage({ auctionId, user, onLogout }: Props) {
  const { auction, isConnected, clockOffset } = useAuction(auctionId)
  const [hasBid, setHasBid] = useState(false)
  const serverNow = useNow() + clockOffset

  useEffect(() => {
    // Only used for "outbid" and "you didn't win". Without it, the page still works.
    getBidder(auctionId).then((bidder) => bidder.hasBid && setHasBid(true), () => {})
  }, [auctionId])

  // Covers a bid placed from another tab.
  if (auction && auction.leaderId === user.id && !hasBid) setHasBid(true)

  return (
    <>
      <Header user={user} onLogout={onLogout}>
        {auction && (
          <span className={`connection ${isConnected ? 'good' : 'warn'}`}>
            <span className="dot" />
            {isConnected ? 'Live · synced' : 'Reconnecting…'}
          </span>
        )}
      </Header>
      <main className="page">
        <nav className="breadcrumb" aria-label="Breadcrumb">
          <Link href="/">Auctions</Link>
          <span aria-hidden="true">/</span>
          <span>{auction?.itemName ?? 'Auction'}</span>
        </nav>

        {auction === undefined && <p className="page-message">Loading…</p>}
        {auction === null && <NotFound what="auction" />}
        {auction &&
          (statusAt(auction, serverNow) === 'CLOSED' ? (
            <EndedView auction={auction} userId={user.id} hasBid={hasBid} />
          ) : (
            <LiveView
              auction={auction}
              userId={user.id}
              hasBid={hasBid}
              isConnected={isConnected}
              serverNow={serverNow}
              onAccepted={() => setHasBid(true)}
            />
          ))}
      </main>
    </>
  )
}

interface LiveViewProps {
  auction: Auction
  userId: number
  hasBid: boolean
  isConnected: boolean
  serverNow: number
  onAccepted: () => void
}

/** Before the end: SCHEDULED, OPEN, or FINALIZING for 2 seconds after it. */
function LiveView({ auction, userId, hasBid, isConnected, serverNow, onAccepted }: LiveViewProps) {
  const status = statusAt(auction, serverNow)
  const isScheduled = status === 'SCHEDULED'
  const target = isScheduled ? auction.startsAt : auction.endsAt
  const clock = timeLeftParts(new Date(target).getTime() - serverNow)
  const leaderText =
    auction.leaderId === null ? 'No bids yet' : auction.leaderId === userId ? 'You' : auction.leaderName

  return (
    <div className="live-layout">
      <section className="live-intro">
        <div className="tile tile-large">
          <span className="tile-letter" aria-hidden="true">
            {auction.itemName[0]}
          </span>
        </div>
        <h1 className="item-name">{auction.itemName}</h1>
        {auction.description && <p className="description">{auction.description}</p>}
        <div className="facts">
          <Fact label="Starting price" value={formatRupees(auction.startingPricePaise)} />
          <Fact label="Min increment" value={formatRupees(auction.minIncrementPaise)} />
          <Fact
            label={isScheduled ? 'Starts at' : 'Ends at'}
            value={formatWhen(target, serverNow)}
          />
        </div>
      </section>

      <section className="live-history">
        <BidHistory bids={auction.recentBids} isClosed={false} />
      </section>

      <aside className="live-side">
        <div className="panel">
          <div className="panel-top">
            <StatusPill status={status} />
            <span className="muted small">{isScheduled ? 'Starts in' : 'Ends in'}</span>
          </div>
          <div className="countdown" role="timer" aria-label={`${clock.join(':')} left`}>
            {['hrs', 'min', 'sec'].map((unit, index) => (
              <div key={unit} className="countdown-box">
                <span className="countdown-value">{clock[index]}</span>
                <span className="countdown-unit">{unit}</span>
              </div>
            ))}
          </div>

          <div className="current">
            <span className="muted small">
              {auction.currentBidPaise === null ? 'Starting price' : 'Current highest bid'}
            </span>
            <span className="current-price">
              {formatRupees(auction.currentBidPaise ?? auction.startingPricePaise)}
            </span>
            <span className="small">
              Leading: <strong>{leaderText}</strong>
            </span>
          </div>

          {!isConnected && (
            <p className="alert warn" role="alert">
              Connection lost. The price may be out of date. Reconnecting…
            </p>
          )}
          <OwnStatus auction={auction} status={status} userId={userId} hasBid={hasBid} />
          {auction.sellerId !== userId && (
            <BidForm
              auction={auction}
              closedLabel={status === 'OPEN' ? null : isScheduled ? 'Not open yet' : 'Bidding closed'}
              onAccepted={onAccepted}
            />
          )}
        </div>
        <p className="note">
          Bids are judged in the order our server receives them. A bid counts only if it arrives
          before the deadline, and you see “accepted” only after it is saved.
        </p>
      </aside>
    </div>
  )
}

interface OwnStatusProps {
  auction: Auction
  status: Status
  userId: number
  hasBid: boolean
}

function OwnStatus({ auction, status, userId, hasBid }: OwnStatusProps) {
  const minimum = formatRupees(auction.nextMinimumPaise)
  if (status === 'FINALIZING') {
    return (
      <StatusBox tone="warn" title="Bidding has closed">
        Bids that arrived in time are being saved. The result appears in a moment.
      </StatusBox>
    )
  }
  if (auction.sellerId === userId) {
    return (
      <StatusBox tone="info" title="This is your auction">
        You cannot bid on it. New bids appear here the moment they are saved.
      </StatusBox>
    )
  }
  if (status === 'SCHEDULED') {
    return (
      <StatusBox tone="info" title="Bidding opens soon">
        Bids are accepted from {formatWhen(auction.startsAt)}.
      </StatusBox>
    )
  }
  if (auction.leaderId === userId) {
    return (
      <StatusBox tone="good" title="You’re the highest bidder">
        Nobody has outbid you. This updates live if that changes.
      </StatusBox>
    )
  }
  if (hasBid) {
    return (
      <StatusBox tone="bad" title="You’ve been outbid">
        {auction.leaderName} bid {formatRupees(auction.currentBidPaise!)}. Bid {minimum} or more to
        lead again.
      </StatusBox>
    )
  }
  return (
    <StatusBox tone="info" title="You haven’t bid yet">
      Bid {minimum} or more to take the lead.
    </StatusBox>
  )
}

/** After the end and the 2 seconds of FINALIZING: the result is final. */
function EndedView({ auction, userId, hasBid }: { auction: Auction; userId: number; hasBid: boolean }) {
  const price = auction.currentBidPaise
  const winner = auction.leaderName

  return (
    <>
      <section className="result-hero">
        <div className="result-text">
          <span className="pill pill-dark">
            <span className="dot" />
            Auction ended · {formatWhen(auction.endsAt)}
          </span>
          <h1>{price === null ? 'Ended with no bids' : `Sold to ${winner} for ${formatRupees(price)}`}</h1>
          <p>
            {auction.itemName} ·{' '}
            {price === null
              ? 'nobody bid before the deadline.'
              : 'the highest accepted bid received before the deadline wins.'}
          </p>
        </div>
        <div className="result-stats">
          <Stat label="Final price" value={price === null ? '—' : formatRupees(price)} />
          <Stat label="Winner" value={winner ?? 'None'} />
          <Stat label="Starting price" value={formatRupees(auction.startingPricePaise)} />
        </div>
      </section>

      <div className="columns">
        <section className="main-column">
          <BidHistory bids={auction.recentBids} isClosed />
        </section>
        <aside className="side-column">
          <Outcome auction={auction} userId={userId} hasBid={hasBid} />
          <Link href="/" className="primary-button">
            <span>Browse auctions</span>
            <span className="button-arrow">
              <ArrowIcon />
            </span>
          </Link>
        </aside>
      </div>
    </>
  )
}

function Outcome({ auction, userId, hasBid }: { auction: Auction; userId: number; hasBid: boolean }) {
  const price = auction.currentBidPaise
  if (auction.sellerId === userId) {
    return price === null ? (
      <StatusBox tone="info" title="Your item did not sell" large>
        Nobody bid before the deadline.
      </StatusBox>
    ) : (
      <StatusBox tone="good" title="Your item sold" large>
        {auction.leaderName} won it with {formatRupees(price)}.
      </StatusBox>
    )
  }
  if (price === null) {
    return (
      <StatusBox tone="info" title="No winner this time" large>
        The auction closed without any bids, so the item was not sold.
      </StatusBox>
    )
  }
  if (auction.leaderId === userId) {
    return (
      <StatusBox tone="good" title="You won this auction" large>
        Your bid of {formatRupees(price)} was the highest at the deadline.
      </StatusBox>
    )
  }
  return (
    <StatusBox tone={hasBid ? 'bad' : 'info'} title={hasBid ? 'You didn’t win' : 'You didn’t bid'} large>
      {auction.leaderName} won with {formatRupees(price)}.
    </StatusBox>
  )
}

interface StatusBoxProps {
  tone: 'good' | 'bad' | 'warn' | 'info'
  title: string
  large?: boolean
  children: ReactNode
}

function StatusBox({ tone, title, large, children }: StatusBoxProps) {
  return (
    <div className={`status-box ${tone} ${large ? 'status-box-large' : ''}`}>
      <span className="label">{large ? 'Your result' : 'Your status'}</span>
      <strong className="status-title">{title}</strong>
      <span>{children}</span>
    </div>
  )
}

const Fact = ({ label, value }: { label: string; value: string }) => (
  <div className="fact">
    <span className="label">{label}</span>
    <span className="fact-value">{value}</span>
  </div>
)

const Stat = ({ label, value }: { label: string; value: string }) => (
  <div className="stat">
    <span className="label">{label}</span>
    <span className="stat-value">{value}</span>
  </div>
)
