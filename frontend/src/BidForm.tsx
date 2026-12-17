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
  // A bid we sent without getting an answer. Sending it again must use the same key.
  const [unanswered, setUnanswered] = useState<{ amountPaise: number; key: string }>()
  // Only problems are shown here. An accepted bid shows as "You are leading" above.
  const [error, setError] = useState('')

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    const amountPaise = Math.round(Number(rupees) * 100)
    // unanswered bid uses the same key so that it is not counted twice if the user presses "Place bid" again.
    const key = unanswered?.amountPaise === amountPaise ? unanswered.key : crypto.randomUUID()
    setIsSending(true)
    try {
      const result = await placeBid(auction.id, amountPaise, key)
      setUnanswered(undefined)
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
        setUnanswered({ amountPaise, key })
        setError('We did not get an answer. Press "Place bid" again. It will not count twice.')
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
