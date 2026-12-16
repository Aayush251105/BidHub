# Configuration

## Backend settings

The backend reads these from `backend/.env`. Copy `.env.example` to create it, and restart the backend after a change. The file holds secrets, so Git ignores it.

| Setting | Required | Default | What it does |
| --- | --- | --- | --- |
| `DATABASE_URL` | Yes | None | The address of the PostgreSQL database |
| `SESSION_SECRET` | Yes | None | Signs the session cookies. Use a long random value. Changing it signs everyone out |
| `BATCH_SIZE` | No | `50` | The most bids saved in one transaction |
| `BATCH_WAIT_MS` | No | `5` | How long a smaller batch waits for more bids to join, in milliseconds |

To create a random secret:

```bash
openssl rand -hex 32
```

With `BATCH_SIZE=1`, every bid is saved separately. This is useful for comparing speeds: see the [test results](RESULTS.md).

## Database settings

`compose.yaml` runs PostgreSQL 17 with the user, password and database all named `bidhub`. These are for local use only. The data is kept in a Docker volume, so it survives a restart.

| Setting | Default | What it does |
| --- | --- | --- |
| `POSTGRES_PORT` | `5432` | The port on your computer |

To use another port, set it when starting the database, and put the same port in `DATABASE_URL`:

```bash
POSTGRES_PORT=5433 docker compose up -d --wait
```

The tests always use port 5432. To change that, edit `backend/vitest.config.ts` and `backend/test/create-test-database.ts`.

## Fixed values

These are set in the code, not in `.env`.

| Value | Where |
| --- | --- |
| The backend listens on `127.0.0.1:3000` | `backend/src/server.ts` |
| The frontend sends requests to `127.0.0.1:3000` | `frontend/vite.config.ts` |
| Auctions are checked for opening and closing every second | `backend/src/auctions/clock.ts` |
| At most 10,000 bids can wait in line for one auction | `backend/src/bidding/place-bid.ts` |
| Saving a batch is tried 5 times, 200 ms apart | `backend/src/bidding/place-bid.ts` |
| A session lasts one day | `backend/src/auth/session.ts` |
| The page shows the latest 20 bids | `backend/src/auctions/view.ts` |

## Commands

Run these from `backend`:

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the backend, and restarts it when a file changes |
| `npm test` | Runs all the tests |
| `npm run typecheck` | Checks the TypeScript types |
| `npm run db:push` | Creates or updates the tables to match `src/db/schema.ts` |
| `npm run db:seed` | **Deletes all data**, then adds the sample users and auction |

Run these from `frontend`:

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the page at http://localhost:5173 |
| `npm run build` | Checks the types and builds the page for production |
| `npm run lint` | Checks the code for common mistakes |
