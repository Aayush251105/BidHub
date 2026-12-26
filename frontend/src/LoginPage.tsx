import { useState, type FormEvent, type ReactNode } from 'react'
import { login } from './api.ts'
import { AlertIcon, ArrowIcon, ClockIcon, LogoMark, OrderIcon, PulseIcon } from './icons.tsx'

// The users that `npm run db:seed` adds.
const DEMO_USERS = ['asha', 'ravi', 'meera']

export function LoginPage({ onLogin }: { onLogin: () => Promise<void> }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [isSending, setIsSending] = useState(false)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setIsSending(true)
    try {
      await login(username, password)
      await onLogin()
    } catch (error) {
      setError((error as Error).message)
      setIsSending(false)
    }
  }

  return (
    <div className="login-page">
      <section className="login-intro">
        <span className="logo">
          <LogoMark />
          BidHub
        </span>
        <div className="login-pitch">
          <span className="eyebrow">Real-time timed auctions</span>
          <h1>
            Bid live.
            <br />
            <span className="accent">Win fair.</span>
          </h1>
          <p>
            Every bid is judged in the order our server receives it, so the price you see is the
            real price, and each auction ends with exactly one winner.
          </p>
        </div>
        <div className="feature-grid">
          <Feature icon={<OrderIcon />} title="Server-ordered bids">
            On a tie, the bid that arrived first wins.
          </Feature>
          <Feature icon={<PulseIcon />} title="Live updates">
            Price, leader and history refresh the moment a bid is saved.
          </Feature>
          <Feature icon={<ClockIcon />} title="Hard deadlines">
            Bidding stops on time, and the result is final.
          </Feature>
        </div>
      </section>

      <section className="login-form-side">
        <form className="login-form" onSubmit={handleSubmit}>
          <div>
            <h2>Sign in</h2>
            <p className="muted">Sign in to join live auctions.</p>
          </div>
          <label className="field">
            Username
            <input
              className="input"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              autoComplete="username"
              placeholder="e.g. ravi"
              required
            />
          </label>
          <label className="field">
            Password
            <input
              className="input"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              required
            />
          </label>
          <button className="primary-button" disabled={isSending}>
            <span>{isSending ? 'Signing in…' : 'Sign in'}</span>
            <span className="button-arrow">
              <ArrowIcon />
            </span>
          </button>
          {error && (
            <p className="alert bad" role="alert">
              <AlertIcon />
              {error}
            </p>
          )}
          <div className="demo-users">
            <span className="muted small">Demo bidders, password bidhub123</span>
            <div className="chips">
              {DEMO_USERS.map((name) => (
                <button type="button" key={name} className="chip" onClick={() => setUsername(name)}>
                  {name}
                </button>
              ))}
            </div>
          </div>
        </form>
      </section>
    </div>
  )
}

function Feature({ icon, title, children }: { icon: ReactNode; title: string; children: string }) {
  return (
    <div className="feature">
      {icon}
      <strong>{title}</strong>
      <span>{children}</span>
    </div>
  )
}
