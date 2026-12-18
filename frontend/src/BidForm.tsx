import { useState, type FormEvent } from 'react'
import { ApiError, placeBid } from './api.ts'
import { formatRupees } from './format.ts'
import type { Auction } from './types.ts'

interface Props {
  auction: Auction
  disabled: boolean
  onAccepted: () => void
}

export function BidForm({ auction, disabled, onAccepted }: Props) {
  const [rupees, setRupees] = useState('')
  const [isSending, setIsSending] = useState(false)
  // Only problems are shown here. An accepted bid shows as "You are leading" above.
  const [error, setError] = useState('')

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    const amountPaise = Math.round(Number(rupees) * 100)
    setIsSending(true)
    try {
      const result = await placeBid(auction.id, amountPaise)
      if (result.status === 'ACCEPTED') {
        setError('')
        setRupees('')
        onAccepted()
      } else {
        setError(result.message)
      }
    } catch (failure) {
      if (failure instanceof ApiError && failure.status < 500) {
        setError(failure.message)
      } else {
        // It may have been saved anyway. The latest bids below will show it if so.
        setError('We did not get an answer. Check the latest bids to see if your bid counted.')
      }
    } finally {
      setIsSending(false)
    }
  }

  return (
    <form className="bid-form" onSubmit={handleSubmit}>
      <label>
        Your bid in rupees (minimum {formatRupees(auction.nextMinimumPaise)})
        <input
          type="number"
          min="0.01"
          step="0.01"
          value={rupees}
          onChange={(event) => setRupees(event.target.value)}
          disabled={disabled}
          required
        />
      </label>
      <button disabled={disabled || isSending}>{isSending ? 'Sending…' : 'Place bid'}</button>
      {error && (
        <p className="bad" role="status">
          {error}
        </p>
      )}
    </form>
  )
}
