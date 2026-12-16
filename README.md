# BidHub

A live auction. People bid, everyone watching sees the true price, and when time runs out the highest bidder wins. It is built to stay correct when hundreds of people bid in the last few seconds.

**Stack:** Node and TypeScript, Fastify, Socket.IO, Drizzle ORM, PostgreSQL, React and Vite.

## Set up

You need [Node 26](https://nodejs.org) and [Docker Desktop](https://www.docker.com/products/docker-desktop/), with Docker running. Ports 3000, 5173 and 5432 must be free.

**1. Start the database**, from the project folder:

```bash
docker compose up -d --wait
```

**2. Prepare and start the backend:**

```bash
cd backend
npm install
cp .env.example .env
npm run db:push
npm run db:seed
npm run dev
```

**3. Start the frontend**, in a second terminal:

```bash
cd frontend
npm install
npm run dev
```

**4. Open http://localhost:5173** and sign in. The password is `bidhub123` for all three users: `asha`, `ravi` and `meera`.

## Try an auction

The sample auction, a vintage camera, runs for 24 hours. To bid against yourself, sign in as another user in a private window. Normal tabs share one sign-in.

To see an auction open and close, add a two-minute one while the backend is running. It opens after 20 seconds. Run this from the project folder:

```bash
docker compose exec postgres psql -U bidhub -d bidhub -c "
  insert into auctions (item_name, starting_price_paise, min_increment_paise, starts_at, ends_at)
  values ('Test guitar', 100000, 10000, now() + interval '20 seconds', now() + interval '140 seconds')
  returning id"
```

Then open `http://localhost:5173/auctions/2`, using the id it returned.

## Run the tests

The database must be running, but the backend does not need to be. From `backend`:

```bash
npm test
```

The tests create their own `bidhub_test` database, so they never touch your data. Each test file starts with a list of the edge cases it covers.

## How a bid works

1. The server reads the bidder from the signed session cookie and checks the request.
2. The bid's arrival time is noted, and it joins the line for that auction.
3. One worker per auction takes up to 50 bids and judges them in arrival order.
4. The whole batch is saved in one database transaction.
5. Only then does each bidder get an answer, and everyone watching gets the new price.

When time is up, the auction waits for bids still in line, then records the highest one as the winner.

| Folder | What is in it |
| --- | --- |
| `backend/src/bidding` | The bid rules, the line of waiting bids, and saving |
| `backend/src/auctions` | What the page shows, live updates, opening and closing |
| `backend/src/auth` | Passwords, sign-in and sessions |
| `backend/src/db` | Tables and sample data |
| `frontend/src` | The sign-in and auction pages |

## Known limitations

- **One backend only.** The line of waiting bids is in the server's memory, so running two backends would break arrival order. Nothing prevents a second one from starting.
- **A crash loses bids still in line.** Their bidders never received an answer, and can safely send the same bid again.
- **A live update is not sent again if sending it fails.** Viewers then see the old price until the next update or until they reconnect.
- **No "still pending" reply.** If saving is slow, the bidder waits for the answer.
- **No limit on how often one person can bid.**
- **The page shows the latest 20 bids,** with no way to load older ones.
- **Not tested with hundreds of real connections.** The timings in the results cover judging and saving only.

## If something goes wrong

| Problem | What to do |
| --- | --- |
| `EADDRINUSE` on port 3000 | Another backend is still running. Stop it with Ctrl+C. Ctrl+Z only pauses it and keeps the port |
| `ECONNREFUSED` on port 5432 | The database is not running. Start Docker, then repeat step 1 |
| Signing in fails right after setup | Run `npm run db:seed` from `backend` |
| You want to start again with clean data | Stop the backend, run `npm run db:seed`, and start it again. This deletes all auctions and bids |

## More documents

- [API reference](docs/API.md)
- [Configuration reference](docs/CONFIGURATION.md)
- [Test results](docs/RESULTS.md): what happened with a lock, a queue and batches
- [Build plan](docs/PLAN.md)
