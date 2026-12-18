# Test results

How BidHub behaves when many people bid at the same moment, and what each change fixed. Measured from 15 to 17 December 2026 on an Apple silicon MacBook Air with 8 GB of memory, with PostgreSQL 17 in Docker.

Sections 1 to 4 tell the story of the single-backend version. Section 5 is the current version, with three backends.

## 1. Without a lock: wrong results

50 people bid at once. Each bid read the price before any other bid had been saved.

| Test | Expected | Run 1 | Run 2 | Run 3 |
| --- | --- | --- | --- | --- |
| Everyone bids ₹1,000: how many are accepted? | 1 | 50 | 50 | 50 |
| Different amounts, up to ₹5,900: what price is shown? | ₹5,900 | ₹3,900 | ₹4,600 | ₹4,200 |

**Cause:** a race condition. Everyone saw "no bids yet", so everyone was accepted, and each save overwrote the last.

## 2. With a row lock: correct price, but not fair

`select … for update` inside a transaction makes bids on one auction take turns. Both tests above passed in every run.

Then 5,000 bids were sent at once, calling `placeBid` directly. In the first test, each bid was higher than the one before it, so **all 5,000 should have been accepted**.

| Test | Run | Total time | Half answered within | 95% answered within | Accepted |
| --- | --- | --- | --- | --- | --- |
| Rising amounts | 1 | 3,918 ms | 2,060 ms | 3,734 ms | 4,087 of 5,000 |
| Rising amounts | 2 | 3,491 ms | 1,762 ms | 3,323 ms | 3,848 of 5,000 |
| Rising amounts | 3 | 3,663 ms | 1,907 ms | 3,481 ms | 3,915 of 5,000 |
| Jumbled amounts | 1 | 1,730 ms | 885 ms | 1,644 ms | 25 |
| Jumbled amounts | 2 | 1,714 ms | 871 ms | 1,630 ms | 23 |

The final price was the highest bid every time. But there were two problems:

- **Unfair:** about 1,000 people were refused only because a later bid overtook theirs. The lock makes bids take turns, but does not keep them in the order they arrived.
- **Slow:** rising bids took 3.5 to 3.9 seconds. The target in the tech spec is under 2 seconds for 5,000 bids.

## 3. With a queue and batches: correct, fair and fast

Each auction has one line of waiting bids in the server's memory. A single worker judges them in arrival order and saves up to 50 in one transaction.

| Test | Run | Total time | Half answered within | 95% answered within | Accepted |
| --- | --- | --- | --- | --- | --- |
| Rising amounts | 1 | 316 ms | 176 ms | 305 ms | 5,000 of 5,000 |
| Rising amounts | 2 | 274 ms | 142 ms | 263 ms | 5,000 of 5,000 |
| Rising amounts | 3 | 278 ms | 140 ms | 267 ms | 5,000 of 5,000 |
| Jumbled amounts | 1 | 163 ms | 99 ms | 158 ms | 24 |
| Jumbled amounts | 2 | 153 ms | 83 ms | 147 ms | 24 |

**Is it the queue or the batching?** The same queue with a batch size of 1 shows what each part does:

| Rising amounts, 5,000 bids | Total time | Accepted |
| --- | --- | --- |
| Lock only | 3.5 to 3.9 s | 3,848 to 4,087 |
| Queue, one bid per save | 5.3 to 5.6 s | 5,000 |
| Queue, up to 50 bids per save | **0.27 to 0.32 s** | **5,000** |

The queue makes bidding fair, and batching makes it fast.

## 4. With safe retries: a little slower, and safe to send twice

Every answer is now stored with the bid's own key, including rejections, so a repeated request gets its original answer. That means more to save.

| Test | Run | Total time | Half answered within | 95% answered within | Accepted |
| --- | --- | --- | --- | --- | --- |
| Rising amounts | 1 | 698 ms | 341 ms | 672 ms | 5,000 of 5,000 |
| Rising amounts | 2 | 659 ms | 337 ms | 631 ms | 5,000 of 5,000 |
| Rising amounts | 3 | 712 ms | 362 ms | 679 ms | 5,000 of 5,000 |
| Jumbled amounts | 1 | 662 ms | 381 ms | 636 ms | 24 |
| Jumbled amounts | 2 | 612 ms | 322 ms | 591 ms | 24 |

This is about twice the time of section 3, but still well under the 2 second target.

Sections 1 to 4 measure judging and saving only, by calling `placeBid` directly, without HTTP.

## 5. Three backends behind Nginx, no queue: survives a crash, but slower

To survive a backend stopping, nothing important may live in one backend's memory. So the queue went, and each request now locks the auction's row, judges its bid and saves it. Live updates pass between backends through PostgreSQL.

These numbers come from `npm run load-test`, through real HTTP requests: 5,000 rising bids at one auction, from 50 signed-in bidders in turn, with 200 waiting for an answer at any moment.

| Version | Run | Total time | Accepted | No answer |
| --- | --- | --- | --- | --- |
| Three backends through Nginx | 1 | 7.61 s | 1,017 | 0 |
| Three backends through Nginx | 2 | 7.34 s | 1,018 | 0 |
| Three backends, one crashed halfway (`kill -9`) | 1 | 7.03 s | 1,450 | 0 |
| One backend, without Nginx | 1 | 6.94 s | 2,662 | 0 |
| One backend, without Nginx | 2 | 6.64 s | 2,686 | 0 |
| **For comparison:** the queue version of section 4, one backend | 1 | **0.81 s** | **5,000** | 0 |
| **For comparison:** the queue version of section 4, one backend | 2 | **0.84 s** | **5,000** | 0 |

In every run, each bid that was told "accepted" was saved, nothing else was, and the price was the highest saved bid.

What this shows:

- **Correct, even through a crash.** Bids on the crashed backend were sent to another one by Nginx, and their idempotency keys stopped any from counting twice.
- **About 9 times slower than the queue for one busy auction,** and over the 2 second target. Every bid waits its turn for the same row, with its own transaction. Three backends are no faster than one, because they all wait for that row.
- **Arrival order is lost in a rush.** All 5,000 bids were higher than the one before, so ideally all would be accepted. Only 1,000 to 2,700 were, because a later, higher bid often got the lock first. The rest were correctly told they were too low for the price at that moment.

We kept this version: it is simpler, and it survives losing a backend.

The idempotency key was removed after these measurements, so each bid does less while holding the lock. A bid sent twice still cannot count twice: the second copy finds its bidder leading, or below the new minimum. One run of that version, with a backend crashed halfway, took 4.30 s instead of 7.03 s, with no bids left unanswered and every check passed. That is a single run, not a full measurement. The queue could come back as one queue per backend, which would bring back most of the speed.

### A problem the load test found

The first runs through Nginx failed 212 bids, and the second run could not even sign in. Nginx opened a new connection for every request, some took over a second under load, and a single slow connection marked a healthy backend as dead. Soon all three were marked dead. Reusing connections, and allowing 3 failures before skipping a backend, brought the failures to 0.

### Stopping a backend during the two-minute simulation

Backend 3002 was stopped with Ctrl+C halfway through `npm run simulate`. Every later bid went to 3001 or 3003 without an error, the repeated request still counted once, and the result matched what was saved.

## What these numbers leave out

- The load test uses 200 connections from one computer, not hundreds of separate browsers with live pages open.
- Everything ran on one laptop, so the backends shared a clock and the network was fast.
