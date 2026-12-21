# BidHub

A live auction. People bid, everyone watching sees the true price, and when time runs out the highest bidder wins. Three backends run behind a load balancer, so any one of them can stop without losing a bid.

**Stack:** Node and TypeScript, Fastify, Socket.IO, Drizzle ORM, PostgreSQL, Nginx, React and Vite.

```
Browser ──→ Vite (5173) ──→ Nginx (8080) ──→ backend 3001 ─┐
                                        ├──→ backend 3002 ─┼──→ PostgreSQL (5432)
                                        └──→ backend 3003 ─┘
```

## Set up

The short version is below. [Running BidHub](docs/RUNNING.md) has the full guide, including how to add, stop and remove backends.

You need [Node 26](https://nodejs.org) and [Docker Desktop](https://www.docker.com/products/docker-desktop/), with Docker running. Ports 3001 to 3003, 5173, 5432 and 8080 must be free.

**1. Start the database and Nginx**, from the project folder:

```bash
docker compose up -d --wait
```

**2. Prepare and start the three backends:**

```bash
cd backend
npm install
cp .env.example .env
npm run db:push
npm run db:seed
npm run start:3
```

Ctrl+C stops all three.

**3. Start the frontend**, in a second terminal:

```bash
cd frontend
npm install
npm run dev
```

**4. Open http://localhost:5173** and sign in. The password is `bidhub123` for all three users: `asha`, `ravi` and `meera`.

**While changing backend code**, run `PORT=3001 npm run dev` instead of `npm run start:3`. It restarts when a file changes, and Nginx skips the two missing backends.

## Try it

The sample auction, a vintage camera, runs for 24 hours. To bid against yourself, sign in as another user in a private window. Normal tabs share one sign-in.

**A two-minute auction between Asha and Ravi.** From `backend`, in a third terminal:

```bash
npm run simulate
```

Open the link it prints. Each bid shows which backend handled it.

**Stop a backend while it runs.** In a fourth terminal:

```bash
kill -INT $(lsof -t -iTCP:3002 -sTCP:LISTEN)
```

Bidding carries on through the other two, and the page reconnects within about a second. Run `npm run start:3` again afterwards to bring all three back. It reports that 3001 and 3003 are busy, which is fine.

**A load test.** `npm run load-test` sends 5,000 bids at one auction through Nginx, then checks that every answer matches what was saved. It adds 50 bidders and an auction to your database.

## Run the tests

The database must be running, but the backends do not need to be. From `backend`:

```bash
npm test
```

The tests create their own `bidhub_test` database, so they never touch your data. One test starts two real backends on ports 3101 and 3102. Each test file starts with a list of the edge cases it covers.

## How it works

**A bid**

1. Nginx sends the request to any backend.
2. The backend reads the bidder from the signed session cookie. It takes the arrival time from the `X-Received-At` header that Nginx adds, so a copy resent after a backend hung keeps its original time.
3. Each backend remembers the newest price it has seen for each auction, including prices other backends share after each accepted bid. A bid that is clearly too low or too late is refused from that memory, once on arrival and again after waiting for a database connection, so it never takes the lock. The memory can only refuse, never accept.
4. In one transaction, it locks the auction's row, so bids on the same auction take turns, even across backends.
5. It judges the bid. If accepted, it saves the bid, the new price, and when the bid reached Nginx. On an exact tie, the bid that reached Nginx first leads, even if a failing backend delayed it. A higher bid already accepted is never undone.
6. After saving, the bidder gets the answer, and everyone watching gets the new price.

**The same bid sent twice never counts twice.** If the first copy was saved, the second finds its bidder already leading, or below the new minimum if someone has outbid them since. The second copy is refused, with that reason.

**Live updates** go over Socket.IO. Each backend passes its updates to the others through PostgreSQL, so a viewer connected to one backend sees bids handled by another. Updates can arrive out of order, so the page keeps the one with the highest `version`.

**Opening and closing.** No background job is needed. The status comes from the time: `SCHEDULED` before the start, `OPEN` until the end, `FINALIZING` for 2 seconds while bids that arrived in time finish saving, then `CLOSED`. Whoever leads then has won.

**When a backend stops,** it finishes the requests it already started, and closes its viewers' connections so they reconnect elsewhere. If it crashes instead, PostgreSQL undoes its unfinished transaction, and Nginx sends the failed request to another backend. That is safe for the reason above.

| Folder | What is in it |
| --- | --- |
| `backend/src/bidding` | The bid rules, and placing a bid |
| `backend/src/auctions` | What the page shows, and live updates |
| `backend/src/auth` | Passwords, sign-in and sessions |
| `backend/src/db` | Tables and sample data |
| `frontend/src` | The sign-in and auction pages |
| `nginx.conf` | How requests are shared between the backends |

## Known limitations

- **One very busy auction is slow.** 5,000 bids sent at once take about 7 seconds, over the 2 second target in the tech spec. Every bid waits its turn for the same row, so more backends do not help one auction. See the [test results](docs/RESULTS.md).
- **Arrival order is used for the deadline, but not between bids.** Each bid is judged by when it reached Nginx, so a bid delayed by a hung backend still counts if it arrived before the end. Exact ties also go by arrival at Nginx. But for different amounts, bids take the lock in whatever order they reach it, and accepted bids stand. A ₹1,200 bid that arrived earlier but is judged after an accepted ₹1,201 is too low, so ₹1,201 wins; in the other order, ₹1,201 would be below the minimum and ₹1,200 would win.
- **A live update is not sent again if sending it fails.** Viewers then see the old price until the next update or until they reconnect.
- **Nginx's clock and the backends' clocks must agree.** Nginx stamps arrival times, and a backend ignores a time that is in its future or more than 30 seconds old, and uses its own clock instead. Locally they run on one computer.
- **PostgreSQL is a single point of failure.** If it stops, bidding stops.
- **No "still pending" reply.** The page gives up after 10 seconds, and the bidder has to check the latest bids to see whether theirs counted.
- **A bid sent again gets a confusing answer.** If the first copy was saved, the second is refused as "already leading" or "too low", although the bid did count.
- **Restart the backends after reseeding or editing an auction.** Each backend remembers auctions' prices and times, and assumes times never change and prices only rise.
- **No limit on how often one person can bid.**
- **The page shows the latest 20 bids,** with no way to load older ones.
- **No page that lists auctions, and no way to create one from the app.** Auctions are added by the seed, the simulation or SQL.
- **`nginx.conf` is written for Docker Desktop** (Mac and Windows). On Linux, the backends' address needs changing.

## If something goes wrong

| Problem | What to do |
| --- | --- |
| `EADDRINUSE` on port 3001, 3002 or 3003 | A backend is still running. Stop it with Ctrl+C. Ctrl+Z only pauses it and keeps the port |
| The page says the server is not available | The backends are not running. Start them with `npm run start:3` |
| `ECONNREFUSED` on port 5432 or 8080 | Docker is not running. Start it, then repeat step 1 |
| Signing in fails right after setup | Run `npm run db:seed` from `backend` |
| You want to start again with clean data | Stop the backends, run `npm run db:seed`, and start them again. This deletes all auctions and bids |

## More documents

- [Running BidHub](docs/RUNNING.md): starting, checking, and adding or removing backends
- [API reference](docs/API.md)
- [Configuration reference](docs/CONFIGURATION.md)
- [Test results](docs/RESULTS.md): a lock, a queue, and three backends
- [Build plan](docs/PLAN.md)
