import { app } from './app.ts'
import { runAuctionClock } from './auctions/clock.ts'

await app.listen({ port: 3000 })
runAuctionClock()
