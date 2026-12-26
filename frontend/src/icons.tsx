import type { ReactNode } from 'react'

// Small line icons, drawn on a 24 × 24 grid. Each takes the text colour.

function Icon({ size = 18, children }: { size?: number; children: ReactNode }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  )
}

export const LogoMark = () => (
  <span className="logo-mark">
    <Icon>
      <path d="M6 4v16M6 12h7a4 4 0 0 0 0-8H6M6 12h8a4 4 0 0 1 0 8H6" />
    </Icon>
  </span>
)

export const ArrowIcon = () => (
  <Icon>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </Icon>
)

export const OrderIcon = () => (
  <Icon size={22}>
    <path d="M4 6h16M4 12h10M4 18h6" />
  </Icon>
)

export const PulseIcon = () => (
  <Icon size={22}>
    <path d="M3 12h4l3-8 4 16 3-8h4" />
  </Icon>
)

export const ClockIcon = () => (
  <Icon size={22}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </Icon>
)

export const AlertIcon = () => (
  <Icon>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 8v5M12 16.5v.5" />
  </Icon>
)
