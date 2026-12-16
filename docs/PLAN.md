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

Done:

10. **Queue and batches.** Bids wait in arrival order and are saved up to 50 at a time.
11. **Safe retries.** A repeated request gets its original answer and never places a second bid.

Left out for now, because of time:

- Stored live events that are sent again if delivery fails, with the spec's `outbox_events` table
- A load test with hundreds of real connections
- A "still pending" reply when saving takes longer than 2 seconds
