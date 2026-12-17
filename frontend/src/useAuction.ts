import { useEffect, useState } from 'react'
import { io } from 'socket.io-client'
import type { Auction } from './types.ts'

/** Follows one auction live. `auction` is undefined while loading, and null if not found. */
export function useAuction(auctionId: number) {
  const [auction, setAuction] = useState<Auction | null>()
  const [isConnected, setIsConnected] = useState(false)
  // How far the viewer's clock is from the server's clock.
  const [clockOffset, setClockOffset] = useState(0)

  useEffect(() => {
    // WebSocket only: one connection that stays on one backend. The default first sends
    // several separate requests, which Nginx could spread over different backends.
    const socket = io({ transports: ['websocket'] })

    function receive(latest: Auction | null) {
      if (latest) setClockOffset(new Date(latest.serverTime).getTime() - Date.now())
      // Messages can arrive in the wrong order, so never go back to an older version.
      setAuction((current) =>
        current && latest && latest.version < current.version ? current : latest,
      )
    }

    // Also runs after a lost connection, which fills in anything we missed.
    socket.on('connect', () => {
      setIsConnected(true)
      socket.emit('auction:join', auctionId)
    })
    socket.on('disconnect', () => setIsConnected(false))
    socket.on('auction:snapshot', receive)
    socket.on('auction:update', receive)

    return () => {
      socket.disconnect()
    }
  }, [auctionId])

  return { auction, isConnected, clockOffset }
}
