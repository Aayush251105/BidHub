import { Link } from './Link.tsx'

export function NotFound({ what = 'page' }: { what?: string }) {
  return (
    <div className="not-found">
      <h1>This {what} does not exist</h1>
      <p className="muted">The link may be wrong, or it may have been removed.</p>
      <Link href="/">Browse auctions</Link>
    </div>
  )
}
