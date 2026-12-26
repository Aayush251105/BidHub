# Configuration

## Backend settings

The backend reads these from `backend/.env`. Copy `.env.example` to create it, and restart the backends after a change. The file holds secrets, so Git ignores it.

| Setting | Required | Default | What it does |
| --- | --- | --- | --- |
| `DATABASE_URL` | Yes | None | The address of the PostgreSQL database |
| `SESSION_SECRET` | Yes | None | Signs the session cookies. Use a long random value. All backends must share it. Changing it signs everyone out |
| `PORT` | No | `3000` | The port this backend listens on. `npm run start:2` sets 3001 and 3002 |
| `TLS_CERT`, `TLS_KEY` | No | None | The backend's certificate and private key. With both, it speaks only HTTPS, which Nginx needs. Without them, plain HTTP, as in the tests. The start scripts set them |
| `BACKEND_NAME` | No | `port` and the port | Shown by `/health`, so you can tell which backend answered. The start scripts set `backend1` and `backend2` |
| `BID_RATE_LIMIT` | No | `10` | Bids each signed-in user may place per window: in total with Redis, counted by each backend separately without it. Over it, the answer is `429`. A value that is not a whole number above 0 stops the backend from starting. See [in-app rate limiting](RATE-LIMIT.md) |
| `BID_RATE_WINDOW_SECONDS` | No | `10` | The length of that window, in seconds |
| `REDIS_URL` | No | None | Where Redis is, such as `redis://localhost:6379`. With it, all backends share one bid count, and each falls back to its own count in memory if Redis fails. A value that is not a URL stops the backend from starting |

A setting given on the command line wins over `.env`, as in `PORT=3005 npm run dev`.

To create a random secret:

```bash
openssl rand -hex 32
```

## Database and Nginx settings

`compose.yaml` runs three things:

- **PostgreSQL 17**, with the user, password and database all named `bidhub`. These are for local use only. The data is kept in a Docker volume, so it survives a restart.
- **Nginx**, the gateway, at https://localhost (port 443; port 80 redirects to it). It serves the built page and shares requests between the backends on ports 3001 and 3002. Port 8443 is the same without rate limits, for the load test. Its rules are in `nginx.conf`, and [the gateway guide](GATEWAY.md) explains them.
- **Redis**, on port 6379, only used when `REDIS_URL` is set. It shares the bid limit's counts between backends. It keeps them in memory only and never saves them, so a restart gives users a fresh window.

All three restart by themselves after a crash or when Docker starts (`restart: unless-stopped`).

Nginx gets only these files from your computer: `nginx.conf`, `certs/public/nginx.crt` and `.key`, `certs/internal/ca.crt`, and the built page in `frontend/dist`.

| Setting | Default | What it does |
| --- | --- | --- |
| `POSTGRES_PORT` | `5432` | The database's port on your computer |

To use another port, set it when starting, and put the same port in `DATABASE_URL`:

```bash
POSTGRES_PORT=5433 docker compose up -d --wait
```

The tests always use port 5432. To change that, edit `backend/vitest.config.ts` and `backend/test/create-test-database.ts`.

## Fixed values

These are set in the code or config files, not in `.env`.

| Value | Where |
| --- | --- |
| Each backend listens on `127.0.0.1` only | `backend/src/server.ts` |
| A stopping backend waits at most 10 seconds for requests already started | `backend/src/server.ts` |
| Vite, while changing the page, sends requests to Nginx at `https://localhost` | `frontend/vite.config.ts` |
| Nginx sends each request to the backend with the fewest open connections | `nginx.conf` |
| Nginx speaks TLS 1.2 and 1.3 only, on both sides | `nginx.conf` |
| Nginx checks that each backend's certificate is signed by the Internal Root CA, for the name `backend.bidhub.internal` | `nginx.conf`, `certs/make-certs.sh` |
| Rate limits per client IP: sign-in and sign-up together 10 a minute (5 at once), bids 10 a second (20 at once), the rest 50 a second (100 at once) | `nginx.conf` |
| A backend believes the client address in `X-Forwarded-For` only when it comes from this computer (Nginx) | `backend/src/app.ts` |
| The session cookie is only sent over HTTPS | `backend/src/auth/session.ts` |
| Server certificates last 397 days, the CAs 10 years | `certs/make-certs.sh` |
| The page gives up on a request after 10 seconds | `frontend/src/api.ts` |
| Nginx skips a backend for 5 seconds after 3 failed attempts, and sends a failed request to the next one | `nginx.conf` |
| Nginx gives up on a backend that has not answered an `/api/` request in 6 seconds, and sends it to the next one. Live connections keep the 60 second default, because they are quiet for 25 seconds between pings | `nginx.conf` |
| Nginx adds `X-Received-At`, the time a request reached it, replacing any value the browser sent | `nginx.conf` |
| A backend uses `X-Received-At` only if it is between 0 and 30 seconds old, and otherwise its own clock | `backend/src/bidding/arrival-time.ts` |
| PostgreSQL ends a transaction whose connection has been silent for 5 seconds, so a vanished backend cannot hold a lock | `compose.yaml` |
| The result is announced 2 seconds after the end time | `backend/src/bidding/rules.ts` and `frontend/src/AuctionPage.tsx`, which must match |
| A session lasts one day | `backend/src/auth/session.ts` |
| The page shows the latest 20 bids | `backend/src/auctions/view.ts` |
| Each backend opens up to 10 database connections, plus 2 for live updates | `backend/src/db/client.ts` (the `pg` default) and `backend/src/auctions/live.ts` |

## Commands

Run these from `backend`:

| Command | What it does |
| --- | --- |
| `npm run start:2` | Starts both backends, on ports 3001 and 3002, with HTTPS. Ctrl+C stops both |
| `npm run start:backend1`, `start:backend2` | Starts one of them |
| `npm run start:rogue` | Starts backend1 with a certificate Nginx does not trust, to test that Nginx refuses it |
| `npm run dev` | Starts backend1, and restarts it when a file changes |
| `npm run simulate` | A two-minute auction between Asha and Ravi, through https://localhost |
| `npm run load-test` | Sends 5,000 bids at one auction through Nginx's port 8443, which has no rate limits, and checks the result. Adds 50 bidders and an auction. Start the backends with `BID_RATE_LIMIT=1000000 npm run start:2` first, or their own bid limit refuses most bids |
| `npm test` | Runs all the tests |
| `npm run typecheck` | Checks the TypeScript types |
| `npm run db:push` | Creates or updates the tables to match `src/db/schema.ts` |
| `npm run db:seed` | **Deletes all data**, then adds the sample users and auction |

The load test has optional settings: `BIDS` (default `5000`), `AT_ONCE`, how many bids wait for an answer at any moment (default `200`), and `SERVER` (default `https://localhost:8443`). For example:

```bash
BIDS=1000 npm run load-test
```

Run these from `frontend`:

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the page at http://localhost:5173, showing changes at once |
| `npm run build` | Checks the types and builds the page that Nginx serves at https://localhost |
| `npm run lint` | Checks the code for common mistakes |

From the project folder:

| Command | What it does |
| --- | --- |
| `./certs/make-certs.sh` | Creates the CAs and certificates that are missing. Add names, such as `backend3`, for more backends |
| `./test-gateway.sh` | Proves the gateway's scenarios. Stop the backends first |
