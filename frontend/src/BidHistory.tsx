import { formatRupees, initials } from './format.ts'
import type { Auction } from './types.ts'

// The server sends at most this many, newest first.
const MAX_BIDS = 20

export function BidHistory({ bids, isClosed }: { bids: Auction['recentBids']; isClosed: boolean }) {
  const note =
    bids.length >= MAX_BIDS
      ? `Latest ${MAX_BIDS}, newest first`
      : `${bids.length} accepted ${bids.length === 1 ? 'bid' : 'bids'}, newest first`

  return (
    <section className="history">
      <div className="history-head">
        <h2>{isClosed ? 'Final bid history' : 'Bid history'}</h2>
        {bids.length > 0 && <span className="muted small">{note}</span>}
      </div>
      {bids.length === 0 ? (
        <p className="empty">{isClosed ? 'Nobody bid before the deadline.' : 'No bids yet.'}</p>
      ) : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Bidder</th>
                <th>Amount</th>
                <th className="align-end">Received</th>
              </tr>
            </thead>
            <tbody>
              {bids.map((bid, index) => (
                <tr key={bid.id}>
                  <td>
                    <span className="bidder">
                      <span className="avatar avatar-small" aria-hidden="true">
                        {initials(bid.bidderName)}
                      </span>
                      <span className="bidder-name">{bid.bidderName}</span>
                      {index === 0 && (
                        <span className="badge">{isClosed ? 'Winning bid' : 'Highest'}</span>
                      )}
                    </span>
                  </td>
                  <td className="amount">{formatRupees(bid.amountPaise)}</td>
                  <td className="align-end muted">
                    <time dateTime={bid.createdAt}>
                      {new Date(bid.createdAt).toLocaleTimeString()}
                    </time>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
