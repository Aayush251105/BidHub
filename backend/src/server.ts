import { app } from './app.ts'
import { runAuctionClock } from './auctions/clock.ts'

// One fixed address, because live updates are attached to a single server.
await app.listen({ port: 3000, host: '127.0.0.1' })
runAuctionClock()
