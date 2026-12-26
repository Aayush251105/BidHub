import { useEffect, useState } from 'react'
import { ApiError, getMe, logout } from './api.ts'
import { AuctionListPage } from './AuctionListPage.tsx'
import { AuctionPage } from './AuctionPage.tsx'
import { Header } from './Header.tsx'
import { LoginPage } from './LoginPage.tsx'
import { usePath } from './navigation.ts'
import type { User } from './types.ts'

/** Returns null when nobody is signed in. */
async function findUser() {
  try {
    return await getMe()
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null
    throw error
  }
}

export function App() {
  // undefined while we find out, null when nobody is signed in.
  const [user, setUser] = useState<User | null>()
  const [hasFailed, setHasFailed] = useState(false)
  const path = usePath()

  useEffect(() => {
    findUser().then(setUser, () => setHasFailed(true))
  }, [])

  async function handleLogout() {
    await logout()
    setUser(null)
  }

  if (hasFailed) {
    return <p className="page-message">The server is not available. Please reload the page.</p>
  }
  if (user === undefined) return <p className="page-message">Loading…</p>
  if (user === null) return <LoginPage onLogin={async () => setUser(await findUser())} />

  // /auctions/2 shows auction 2. Any other address shows the list.
  const auctionId = Number(path.match(/^\/auctions\/(\d+)$/)?.[1])
  if (auctionId) {
    return <AuctionPage key={auctionId} auctionId={auctionId} user={user} onLogout={handleLogout} />
  }
  return (
    <>
      <Header user={user} onLogout={handleLogout} />
      <AuctionListPage />
    </>
  )
}
