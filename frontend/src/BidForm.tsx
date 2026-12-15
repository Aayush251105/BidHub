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
  const [answer, setAnswer] = useState<{ isGood: boolean; text: string }>()

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    const amountPaise = Math.round(Number(rupees) * 100)
    setIsSending(true)
    try {
      const result = await placeBid(auction.id, amountPaise)
      if (result.status === 'ACCEPTED') {
        setAnswer({ isGood: true, text: `Your bid of ${formatRupees(amountPaise)} was accepted.` })
        setRupees('')
        onAccepted()
      } else {
        setAnswer({ isGood: false, text: result.message })
      }
    } catch (error) {
      const text =
        error instanceof ApiError
          ? error.message
          : 'We lost the connection. Check the bid history before trying again.'
      setAnswer({ isGood: false, text })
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
      <button disabled={disabled || isSending}>Place bid</button>
      {answer && (
        <p className={answer.isGood ? 'good' : 'bad'} role="status">
          {answer.text}
        </p>
      )}
    </form>
  )
}
