import type { ReactNode } from 'react'
import { initials } from './format.ts'
import { LogoMark } from './icons.tsx'
import { Link } from './Link.tsx'
import type { User } from './types.ts'

interface Props {
  user: User
  onLogout: () => void
  /** Shown before the user's name, such as the live connection's state. */
  children?: ReactNode
}

export function Header({ user, onLogout, children }: Props) {
  return (
    <header className="site-header">
      <div className="site-header-inner">
        <Link href="/" className="logo">
          <LogoMark />
          BidHub
        </Link>
        <div className="header-right">
          {children}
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
