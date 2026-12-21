# Configuration

## Backend settings

The backend reads these from `backend/.env`. Copy `.env.example` to create it, and restart the backends after a change. The file holds secrets, so Git ignores it.

| Setting | Required | Default | What it does |
| --- | --- | --- | --- |
| `DATABASE_URL` | Yes | None | The address of the PostgreSQL database |
| `SESSION_SECRET` | Yes | None | Signs the session cookies. Use a long random value. All backends must share it. Changing it signs everyone out |
| `PORT` | No | `3000` | The port this backend listens on. `npm run start:3` sets 3001, 3002 and 3003 |

A setting given on the command line wins over `.env`, as in `PORT=3001 npm run dev`.

To create a random secret:

```bash
openssl rand -hex 32
```

## Database and Nginx settings

`compose.yaml` runs two things:

- **PostgreSQL 17**, with the user, password and database all named `bidhub`. These are for local use only. The data is kept in a Docker volume, so it survives a restart.
- **Nginx**, at http://localhost:8080, sharing requests between the backends on ports 3001, 3002 and 3003. Its rules are in `nginx.conf`.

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
| The frontend sends requests to Nginx at `127.0.0.1:8080` | `frontend/vite.config.ts` |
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
| `npm run start:3` | Starts three backends, on ports 3001 to 3003. Ctrl+C stops all three |
| `npm run dev` | Starts one backend, and restarts it when a file changes |
| `npm run simulate` | A two-minute auction between Asha and Ravi, through Nginx |
| `npm run load-test` | Sends 5,000 bids at one auction through Nginx and checks the result. Adds 50 bidders and an auction |
| `npm test` | Runs all the tests |
| `npm run typecheck` | Checks the TypeScript types |
| `npm run db:push` | Creates or updates the tables to match `src/db/schema.ts` |
| `npm run db:seed` | **Deletes all data**, then adds the sample users and auction |

The load test has optional settings: `BIDS` (default `5000`), `AT_ONCE`, how many bids wait for an answer at any moment (default `200`), and `SERVER` (default `http://127.0.0.1:8080`). For example:

```bash
BIDS=1000 SERVER=http://127.0.0.1:3001 npm run load-test
```

Run these from `frontend`:

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the page at http://localhost:5173 |
| `npm run build` | Checks the types and builds the page for production |
| `npm run lint` | Checks the code for common mistakes |
