# BidHub

A live auction. People sign up, list items for sale, and bid, everyone watching sees the true price, and when time runs out the highest bidder wins. Two backends run behind a secure Nginx gateway, so either one can stop without losing a bid.

**Stack:** Node and TypeScript, Fastify, Socket.IO, Drizzle ORM, PostgreSQL, Redis (optional), Nginx, React and Vite.

```
Browser ──HTTPS──→ Nginx (443) ──HTTPS──→ backend1 (3001) ─┐
                     │                 └→ backend2 (3002) ─┼──→ PostgreSQL (5432)
                     └─ serves the page
```

Nginx is the only way in. It encrypts traffic on both sides and checks each backend's certificate, sends each request to the less busy backend, moves traffic away from a failing one, and limits how fast each IP can send requests. [The secure gateway](docs/GATEWAY.md) explains it and how to test it.

## Set up

The short version is below. [Running BidHub](docs/RUNNING.md) has the full guide, including how to add, stop and remove backends.

You need [Node 26](https://nodejs.org) and [Docker Desktop](https://www.docker.com/products/docker-desktop/), with Docker running. Ports 80, 443, 8443, 3001, 3002, 5432 and 6379 must be free.

**1. Create the certificates, and make your Mac trust them**, from the project folder. The second line asks for your password:

```bash
./certs/make-certs.sh
sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain certs/public/ca.crt
```

**2. Build the page**, which Nginx serves:

```bash
cd frontend
npm install
npm run build
cd ..
```

**3. Start the database and Nginx:**

```bash
docker compose up -d --wait
```

**4. Prepare and start the two backends:**

```bash
cd backend
npm install
cp .env.example .env
npm run db:push
npm run db:seed
npm run start:2
```

Ctrl+C stops both.

**5. Open https://localhost** and sign in. The password is `bidhub123` for all three users: `asha`, `ravi` and `meera`. Or create your own account with "Create an account".

**While changing code,** run `npm run dev` in `backend` instead of `start:2` (backend1, restarting when a file changes), and `npm run dev` in `frontend`, then open http://localhost:5173.

## Try it

The seed adds five auctions: three open, one that starts tomorrow, and one that has ended. The vintage camera runs for 24 hours. Each user sells one or more of the others, and cannot bid on their own. List your own item with "Sell an item", and follow your auctions and bids under "My auctions" and "My bids". To bid against yourself, sign in as another user in a private window. Normal tabs share one sign-in.

**A two-minute auction between Asha and Ravi.** From `backend`, in another terminal:

```bash
npm run simulate
```

Open the link it prints. Each bid shows which backend handled it.

**Stop a backend while it runs:**

```bash
kill -INT $(lsof -t -iTCP:3002 -sTCP:LISTEN)
```

Bidding carries on through the other one, and the page reconnects within about a second. Run `npm run start:backend2` to bring it back.

**Prove the gateway.** With the backends stopped, run `./test-gateway.sh` from the project folder. It checks load balancing, failover, the certificate checks, rate limits and a full restart.

**A load test.** `npm run load-test` sends 5,000 bids at one auction through Nginx's port 8443, which has no rate limits, then checks that every answer matches what was saved. It adds 50 bidders and an auction to your database. Start the backends with `BID_RATE_LIMIT=1000000 npm run start:2` first, or their own bid limit refuses most bids.

**See the in-app rate limit.** Each signed-in user may place 10 bids every 10 seconds, counted by the backend itself, or shared between backends through Redis when `REDIS_URL` is set. [In-app rate limiting](docs/RATE-LIMIT.md) has the Postman steps.

## Run the tests

Docker must be running (the database and Redis), but the backends do not need to be. From `backend`:

```bash
npm test
```

The tests create their own `bidhub_test` database and use Redis database 15, so they never touch your data. One test starts two real backends on ports 3101 and 3102. Each test file starts with a list of the edge cases it covers.

## How it works

**A bid**

1. Nginx decrypts the request, checks the rate limit, and sends it over a new HTTPS connection to the backend with the fewest open connections.
2. The backend reads the bidder from the signed session cookie, and refuses the bid with `429` if that bidder has sent more than 10 in the last 10 seconds. It takes the arrival time from the `X-Received-At` header that Nginx adds, so a copy resent after a backend hung keeps its original time.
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
| `backend/src/auctions` | Listing and creating auctions, what the page shows, and live updates |
| `backend/src/auth` | Passwords, sign-up, sign-in and sessions |
| `backend/src/rate-limit` | The in-app limit on bids per user, in memory or in Redis |
| `backend/src/db` | Tables and sample data |
| `frontend/src` | Sign-in and sign-up, the auction lists, the sell form, and the auction page |
| `nginx.conf` | The gateway: HTTPS, load balancing, failover, rate limits |
| `certs` | The script that creates the certificates |

## Known limitations

- **One very busy auction is slow.** 5,000 bids sent at once take about 7 seconds, over the 2 second target in the tech spec. Every bid waits its turn for the same row, so more backends do not help one auction. See the [test results](docs/RESULTS.md).
- **Arrival order is used for the deadline, but not between bids.** Each bid is judged by when it reached Nginx, so a bid delayed by a hung backend still counts if it arrived before the end. Exact ties also go by arrival at Nginx. But for different amounts, bids take the lock in whatever order they reach it, and accepted bids stand. A ₹1,200 bid that arrived earlier but is judged after an accepted ₹1,201 is too low, so ₹1,201 wins; in the other order, ₹1,201 would be below the minimum and ₹1,200 would win.
- **A live update is not sent again if sending it fails.** Viewers then see the old price until the next update or until they reconnect.
- **Nginx's clock and the backends' clocks must agree.** Nginx stamps arrival times, and a backend ignores a time that is in its future or more than 30 seconds old, and uses its own clock instead. Locally they run on one computer.
- **PostgreSQL is a single point of failure.** If it stops, bidding stops.
- **No "still pending" reply.** The page gives up after 10 seconds, and the bidder has to check the latest bids to see whether theirs counted.
- **A bid sent again gets a confusing answer.** If the first copy was saved, the second is refused as "already leading" or "too low", although the bid did count.
- **Restart the backends after reseeding or editing an auction.** Each backend remembers auctions' prices and times, and assumes times never change and prices only rise.
- **Nginx's rate limits are per IP, not per person.** People behind one network address share a limit. On a Mac, all your own browser tabs count as one IP.
- **Without Redis, the in-app bid limit is counted by each backend separately,** so with 2 backends a user can place up to twice the limit. The same happens while Redis is down, as each backend falls back to its own count. Its fixed window also lets up to twice the limit through in a moment, at a window's edge, and a restart forgets the counts. [In-app rate limiting](docs/RATE-LIMIT.md) explains these choices.
- **Nginx only notices a failed backend when a request fails.** It does not check backends in the background (that needs Nginx Plus or another tool), so the first request to a dead backend is retried on the other one.
- **The page shows the latest 20 bids,** with no way to load older ones.
- **Auctions cannot be edited or deleted once listed,** and there is no search. The lists show 18 auctions a page.
- **`nginx.conf` is written for Docker Desktop** (Mac and Windows). On Linux, the backends' address needs changing.

## If something goes wrong

| Problem | What to do |
| --- | --- |
| `EADDRINUSE` on port 3001 or 3002 | A backend is still running. Stop it with Ctrl+C. Ctrl+Z only pauses it and keeps the port |
| The browser warns about the certificate | Trust the CA (step 1), then quit and reopen the browser |
| `502 Bad Gateway`, or the page says the server is not available | The backends are not running. Start them with `npm run start:2` |
| https://localhost or port 5432 does not respond | Docker is not running. Start it, then repeat step 3 |
| A blank page | Run `npm run build` in `frontend` |
| Signing in fails right after setup | Run `npm run db:seed` from `backend` |
| You want to start again with clean data | Stop the backends, run `npm run db:seed`, and start them again. This deletes all auctions and bids. Restarting matters: the backends remember the old prices |

## More documents

- [Running BidHub](docs/RUNNING.md): starting, checking, and adding or removing backends
- [The secure gateway](docs/GATEWAY.md): HTTPS, certificates, load balancing, failover, rate limits, and how to test them
- [In-app rate limiting](docs/RATE-LIMIT.md): the approach, trade-offs, settings, and how to test it
- [API reference](docs/API.md)
- [Configuration reference](docs/CONFIGURATION.md)
- [Test results](docs/RESULTS.md): a lock, a queue, and three backends
- [Build plan](docs/PLAN.md)
