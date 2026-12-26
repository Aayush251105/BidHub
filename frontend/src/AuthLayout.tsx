import type { ReactNode } from 'react'
import { ClockIcon, LogoMark, OrderIcon, PulseIcon } from './icons.tsx'

/** The sign-in and sign-up pages: what BidHub is on the left, the form on the right. */
export function AuthLayout({ children }: { children: ReactNode }) {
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
      <section className="login-form-side">{children}</section>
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
