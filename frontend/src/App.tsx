import { useEffect, useState, type ReactNode } from 'react'
import { ApiError, getMe, logout, SIGNED_OUT_EVENT } from './api.ts'
import { AuctionListPage } from './AuctionListPage.tsx'
import { AuctionPage } from './AuctionPage.tsx'
import { Header } from './Header.tsx'
import { LoginPage } from './LoginPage.tsx'
import { navigate, usePath } from './navigation.ts'
import { NotFound } from './NotFound.tsx'
import { SellPage } from './SellPage.tsx'
import { SignupPage } from './SignupPage.tsx'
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
    // The sign-in ran out: show the sign-in page. The address stays, so you come back here.
    const signedOut = () => setUser(null)
    addEventListener(SIGNED_OUT_EVENT, signedOut)
    return () => removeEventListener(SIGNED_OUT_EVENT, signedOut)
  }, [])

  async function handleLogout() {
    await logout()
    setUser(null)
    navigate('/')
  }

  if (hasFailed) {
    return <p className="page-message">The server is not available. Please reload the page.</p>
  }
  if (user === undefined) return <p className="page-message">Loading…</p>
  if (user === null) {
    if (path === '/signup') {
      return (
        <SignupPage
          onSignup={async () => {
            setUser(await findUser())
            navigate('/')
          }}
        />
      )
    }
    return <LoginPage onLogin={async () => setUser(await findUser())} />
  }

  // /auctions/2 shows auction 2. It has its own header, which shows the live connection.
  const auctionId = Number(path.match(/^\/auctions\/(\d+)$/)?.[1])
  if (auctionId) {
    return <AuctionPage key={auctionId} auctionId={auctionId} user={user} onLogout={handleLogout} />
  }

  let page: ReactNode
  if (path === '/' || path === '/signup') page = <AuctionListPage key="all" scope="all" user={user} />
  else if (path === '/my-bids') page = <AuctionListPage key="bids" scope="bids" user={user} />
  else if (path === '/my-auctions') page = <AuctionListPage key="mine" scope="mine" user={user} />
  else if (path === '/sell') page = <SellPage />
  else page = (
    <main className="page">
      <NotFound />
    </main>
  )

  return (
    <>
      <Header user={user} onLogout={handleLogout} />
      {page}
    </>
  )
}
