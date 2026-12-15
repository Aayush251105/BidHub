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

## Part 2: stronger, only where needed

These ideas from the tech spec come after Part 1 works:

- Safe retries, so a repeated request never places a second bid. Adds the spec's `bid_requests` table and `bids.request_id`
- An in-memory queue that saves bids in batches
- Stored live events that are sent again if delivery fails. Adds the spec's `outbox_events` table
- A load test with hundreds of bidders
