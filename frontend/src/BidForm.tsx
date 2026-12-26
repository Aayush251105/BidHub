import { useState, type FormEvent } from 'react'
import { ApiError, placeBid } from './api.ts'
import { formatRupees } from './format.ts'
import { ArrowIcon } from './icons.tsx'
import type { Auction } from './types.ts'

interface Props {
  auction: Auction
  /** Why bids cannot be sent now, shown on the button. null while the auction is open. */
  closedLabel: string | null
  onAccepted: () => void
}

interface Feedback {
  tone: 'good' | 'bad'
  title: string
  text: string
  code?: string
}

export function BidForm({ auction, closedLabel, onAccepted }: Props) {
  const disabled = closedLabel !== null
  const [rupees, setRupees] = useState('')
  const [isSending, setIsSending] = useState(false)
  const [feedback, setFeedback] = useState<Feedback | null>(null)

  const minimum = auction.nextMinimumPaise
  // Quick picks: the minimum, then one and five increments above it.
  const picks = [minimum, minimum + auction.minIncrementPaise, minimum + 5 * auction.minIncrementPaise]

  function choose(value: string) {
    setRupees(value)
    setFeedback(null)
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    const amountPaise = Math.round(Number(rupees) * 100)
    setIsSending(true)
    try {
      const result = await placeBid(auction.id, amountPaise)
      if (result.status === 'ACCEPTED') {
        setRupees('')
        setFeedback({ tone: 'good', title: 'Bid accepted', text: `Your bid of ${formatRupees(amountPaise)} is saved.` })
        onAccepted()
      } else {
        setFeedback({ tone: 'bad', title: 'Bid rejected', text: result.message, code: result.code })
      }
    } catch (failure) {
      if (failure instanceof ApiError && failure.status < 500) {
        setFeedback({ tone: 'bad', title: 'Bid not sent', text: failure.message })
      } else {
        // It may have been saved anyway. The bid history will show it if so.
        setFeedback({
          tone: 'bad',
          title: 'No answer',
          text: 'We did not get an answer. Check the bid history to see if your bid counted.',
        })
      }
    } finally {
      setIsSending(false)
    }
  }

  return (
    <form className="bid-form" onSubmit={handleSubmit}>
      <div className="bid-form-head">
        <label htmlFor="bid-amount">Your bid</label>
        <span className="muted small">
          Minimum next bid <strong>{formatRupees(minimum)}</strong>
        </span>
      </div>
      <div className="money-input">
        <span aria-hidden="true">₹</span>
        <input
          id="bid-amount"
          type="number"
          min="0.01"
          step="0.01"
          inputMode="decimal"
          placeholder={(minimum / 100).toLocaleString('en-IN')}
          value={rupees}
          onChange={(event) => choose(event.target.value)}
          disabled={disabled}
          required
        />
      </div>
      <div className="chips">
        {picks.map((paise, index) => (
          <button
            type="button"
            key={index}
            className="chip chip-outline"
            onClick={() => choose(String(paise / 100))}
            disabled={disabled}
          >
            {index === 0 ? `Min ${formatRupees(paise)}` : formatRupees(paise)}
          </button>
        ))}
      </div>
      <button className="primary-button" disabled={disabled || isSending}>
        <span>{closedLabel ?? (isSending ? 'Sending…' : 'Place bid')}</span>
        <span className="button-arrow">
          <ArrowIcon />
        </span>
      </button>
      {feedback && (
        <div className={`status-box ${feedback.tone}`} role="status">
          <strong>{feedback.title}</strong>
          <span>{feedback.text}</span>
          {feedback.code && <code>{feedback.code}</code>}
        </div>
      )}
    </form>
  )
}
