import { useState, type FormEvent } from 'react'
import { createAuction } from './api.ts'
import { FormError, SubmitButton } from './FormParts.tsx'
import { Link } from './Link.tsx'
import { navigate } from './navigation.ts'

const HOUR = 60 * 60 * 1000

// How long it runs, instead of an end time: simpler, and cannot end before it starts.
const DURATIONS = [
  { label: '10 minutes', ms: HOUR / 6 },
  { label: '1 hour', ms: HOUR },
  { label: '6 hours', ms: 6 * HOUR },
  { label: '1 day', ms: 24 * HOUR },
  { label: '3 days', ms: 72 * HOUR },
  { label: '7 days', ms: 168 * HOUR },
]

/** A date-time box wants local time as "2026-12-27T15:30", with no time zone. */
function toLocalInput(time: number) {
  const date = new Date(time - new Date(time).getTimezoneOffset() * 60_000)
  return date.toISOString().slice(0, 16)
}

const rupeesToPaise = (rupees: string) => Math.round(Number(rupees) * 100)

export function SellPage() {
  const [itemName, setItemName] = useState('')
  const [description, setDescription] = useState('')
  const [startingPrice, setStartingPrice] = useState('')
  const [increment, setIncrement] = useState('')
  const [startsLater, setStartsLater] = useState(false)
  const [startsAt, setStartsAt] = useState(() => toLocalInput(Date.now() + HOUR))
  // Only a hint for the date picker. The server checks the real rule when you list it.
  const [earliestStart] = useState(() => toLocalInput(Date.now()))
  const [durationMs, setDurationMs] = useState(24 * HOUR)
  const [error, setError] = useState('')
  const [isSending, setIsSending] = useState(false)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    const start = startsLater ? new Date(startsAt).getTime() : Date.now()
    setIsSending(true)
    try {
      const { id } = await createAuction({
        itemName,
        description,
        startingPricePaise: rupeesToPaise(startingPrice),
        minIncrementPaise: rupeesToPaise(increment),
        startsAt: new Date(start).toISOString(),
        endsAt: new Date(start + durationMs).toISOString(),
      })
      navigate(`/auctions/${id}`)
    } catch (failure) {
      setError((failure as Error).message)
      setIsSending(false)
    }
  }

  return (
    <main className="page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/my-auctions">My auctions</Link>
        <span aria-hidden="true">/</span>
        <span>Sell an item</span>
      </nav>

      <form className="sell-form" onSubmit={handleSubmit}>
        <div>
          <h1 className="item-name">Sell an item</h1>
          <p className="muted">
            Once it starts, the auction cannot be changed. Check the details before you list it.
          </p>
        </div>

        <label className="field">
          Item name
          <input
            className="input"
            value={itemName}
            onChange={(event) => setItemName(event.target.value)}
            minLength={2}
            maxLength={80}
            placeholder="e.g. Brass telescope"
            required
          />
        </label>

        <label className="field">
          <span>
            Description <span className="optional">optional</span>
          </span>
          <textarea
            className="input textarea"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            maxLength={1000}
            rows={4}
            placeholder="Condition, age, what is included"
          />
        </label>

        <div className="field-row">
          <label className="field">
            Starting price
            <span className="money-input">
              <span aria-hidden="true">₹</span>
              <input
                type="number"
                min="1"
                step="1"
                inputMode="numeric"
                value={startingPrice}
                onChange={(event) => setStartingPrice(event.target.value)}
                required
              />
            </span>
          </label>
          <label className="field">
            Minimum increment
            <span className="money-input">
              <span aria-hidden="true">₹</span>
              <input
                type="number"
                min="1"
                step="1"
                inputMode="numeric"
                value={increment}
                onChange={(event) => setIncrement(event.target.value)}
                required
              />
            </span>
          </label>
        </div>

        <fieldset className="field">
          <legend>Starts</legend>
          <div className="choice-row">
            <label className="choice">
              <input type="radio" checked={!startsLater} onChange={() => setStartsLater(false)} />
              Right away
            </label>
            <label className="choice">
              <input type="radio" checked={startsLater} onChange={() => setStartsLater(true)} />
              Later
            </label>
          </div>
          {startsLater && (
            <input
              className="input"
              type="datetime-local"
              aria-label="Start time"
              value={startsAt}
              min={earliestStart}
              onChange={(event) => setStartsAt(event.target.value)}
              required
            />
          )}
        </fieldset>

        <label className="field">
          Runs for
          <select
            className="input"
            value={durationMs}
            onChange={(event) => setDurationMs(Number(event.target.value))}
          >
            {DURATIONS.map(({ label, ms }) => (
              <option key={ms} value={ms}>
                {label}
              </option>
            ))}
          </select>
        </label>

        <SubmitButton label={isSending ? 'Listing…' : 'List item'} disabled={isSending} />
        <FormError message={error} />
      </form>
    </main>
  )
}
