# BidHub, step by step

Each step adds one idea and ends with something you can run.

## Part 1: a simple auction that works

1. **A server.** It starts and answers one request.
2. **The database.** The spec's users, auctions and bids tables, with a little sample data.
3. **Show an auction.** Read one from the database and return it.
4. **Place a bid.** Check the minimum, save the bid, update the price.
5. **Break it, then fix it.** Send many bids at once, watch the price go wrong, and fix it with a database lock.
6. **Log in.** Know who is bidding.
7. **The end.** Stop at the deadline and announce the winner.
8. **Live updates.** Everyone watching sees a new price immediately.
9. **The page.** Show it all in the browser, including the bid history and your own status.

Tests start at step 4, where the first real rules appear.

## Part 2: stronger

10. **Queue and batches.** Bids wait in arrival order and are saved up to 50 at a time.
11. **Safe retries.** A repeated request gets its original answer and never places a second bid.

## Part 3: three backends

Any backend may stop, so nothing important may live in one backend's memory.

12. **No clock.** The status comes from the time, and whoever leads at the end has won.
13. **No queue.** Each request locks the auction, judges its bid and saves it. This replaced step 10, trading speed for simplicity.
14. **Stopping gently.** Each backend takes its port from a setting, and finishes its requests before exiting.
15. **Live updates between backends,** through PostgreSQL.
16. **Nginx in front of three backends,** with WebSocket-only live updates and a 5 second limit on silent transactions.
17. **The page:** "Sending…" on the button, and a 10 second limit on requests.
18. **Load test and failover checks.** See the [test results](RESULTS.md).
19. **No idempotency key.** The bid rules already stop a bid counting twice, so the key and the `bid_requests` table went. Each bid holds the lock for less time, and a bid sent again gets "already leading" or "too low" instead of its original answer.

Left out for now:

- Stored live events that are sent again if delivery fails, with the spec's `outbox_events` table
- A "still pending" reply when saving takes longer than 2 seconds
- One queue per backend, to bring back speed for one busy auction
