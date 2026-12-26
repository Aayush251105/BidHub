import type { ReactNode } from 'react'
import { initials } from './format.ts'
import { LogoMark } from './icons.tsx'
import { Link } from './Link.tsx'
import { usePath } from './navigation.ts'
import type { User } from './types.ts'

const NAV = [
  { href: '/', label: 'Auctions' },
  { href: '/my-bids', label: 'My bids' },
  { href: '/my-auctions', label: 'My auctions' },
]

interface Props {
  user: User
  onLogout: () => void
  /** Shown before the user's name, such as the live connection's state. */
  children?: ReactNode
}

export function Header({ user, onLogout, children }: Props) {
  const path = usePath()

  return (
    <header className="site-header">
      <div className="site-header-inner">
        <div className="header-left">
          <Link href="/" className="logo">
            <LogoMark />
            BidHub
          </Link>
          <nav className="main-nav" aria-label="Main">
            {NAV.map(({ href, label }) => (
              <Link key={href} href={href} aria-current={path === href ? 'page' : undefined}>
                {label}
              </Link>
            ))}
          </nav>
        </div>
        <div className="header-right">
          {children}
          <Link href="/sell" className="sell-link" aria-current={path === '/sell' ? 'page' : undefined}>
            Sell an item
          </Link>
          <span className="user">
            <span className="avatar" aria-hidden="true">
              {initials(user.displayName)}
            </span>
            {user.displayName}
          </span>
          <button type="button" className="link-button" onClick={onLogout}>
            Sign out
          </button>
        </div>
      </div>
    </header>
  )
}
