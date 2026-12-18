# Running BidHub

How to start BidHub with three backends, check that it works, and add, stop or remove backends while it runs.

```
Browser ──→ Vite (5173) ──→ Nginx (8080) ──→ backend 3001 ─┐
                                        ├──→ backend 3002 ─┼──→ PostgreSQL (5432)
                                        └──→ backend 3003 ─┘
```

| Part | Port | Runs in |
| --- | --- | --- |
| The page (Vite) | 5173 | A terminal |
| Nginx, the load balancer | 8080 | Docker |
| Backends | 3001, 3002, 3003 | Terminals |
| PostgreSQL | 5432 | Docker |

## 1. What you need

- [Node 26](https://nodejs.org)
- [Docker Desktop](https://www.docker.com/products/docker-desktop/), open and running
- Free ports: 3001 to 3003, 5173, 5432 and 8080

## 2. First time only

From the project folder:

```bash
docker compose up -d --wait

cd backend
npm install
cp .env.example .env
npm run db:push
npm run db:seed

cd ../frontend
npm install
```

- `db:push` creates the tables.
- `db:seed` adds three users, `asha`, `ravi` and `meera`, all with the password `bidhub123`, and one auction that runs for 24 hours.

After pulling new code, run `npm run db:push` from `backend` again in case the tables changed.

## 3. Start everything

You need Docker running, then two terminals.

**Docker** (PostgreSQL and Nginx), from the project folder. Skip this if they are already running:

```bash
docker compose up -d --wait
```

**Terminal 1: three backends**

```bash
cd backend
npm run start:3
```

**Terminal 2: the page**

```bash
cd frontend
npm run dev
```

Open http://localhost:5173 and sign in. To bid against yourself, sign in as another user in a private window.

### Or: each backend in its own terminal

This makes it easy to stop one backend and see what happens. Use it instead of `npm run start:3`:

```bash
# Terminal 1
cd backend
PORT=3001 npm run dev

# Terminal 2
cd backend
PORT=3002 npm run dev

# Terminal 3
cd backend
PORT=3003 npm run dev
```

`npm run dev` also restarts that backend whenever you save a code file.

## 4. Check that it works

| Check | How | Expected |
| --- | --- | --- |
| Nginx reaches the backends | Open http://localhost:8080/health | `{"status":"ok"}` |
| Requests are shared | Send `GET http://localhost:8080/health` in Postman a few times, and look at the `X-Backend` response header | It ends in `:3001`, `:3002`, `:3003`, `:3001` and so on |
| The page is live | Sign in at http://localhost:5173 | The price and a countdown, with no "Connection lost" warning |

## 5. Stop one backend

**If each backend has its own terminal:** press Ctrl+C in that terminal.

**If you used `npm run start:3`:** Ctrl+C there would stop all three. Instead, run this from any terminal, with the port you want to stop:

```bash
kill -INT $(lsof -t -iTCP:3002 -sTCP:LISTEN)
```

**What happens:**

- The backend finishes the bids it already started, within 10 seconds, then exits.
- Its viewers' pages show "Connection lost" for about a second, then reconnect through another backend.
- Nginx sends new requests to the other backends. `X-Backend` stops showing that port.
- Nobody loses a bid.

**To see a crash instead,** use `kill -9 $(lsof -t -iTCP:3002 -sTCP:LISTEN)`. PostgreSQL undoes any bid it was halfway through saving, and Nginx sends that request to another backend.

## 6. Start it again

```bash
cd backend
PORT=3002 npm run dev
```

Nginx tries it again within 5 seconds and starts sending it requests. You do not need to change anything in Nginx.

## 7. Add a fourth backend

**1. Start it** in a new terminal:

```bash
cd backend
PORT=3004 npm run dev
```

It already receives live updates from the other backends, but Nginx does not know about it yet.

**2. Add it to Nginx.** In `nginx.conf`, add a line under the other three:

```nginx
  server host.docker.internal:3004 resolve max_fails=3 fail_timeout=5s;
```

**3. Check the file, then reload Nginx**, from the project folder:

```bash
docker compose exec nginx nginx -t
docker compose exec nginx nginx -s reload
```

The first command must end with "test is successful". If it does not, fix `nginx.conf` before reloading: until then, the old settings stay in use.

Reloading drops nothing. Nginx starts using the new list for new requests, and finishes the requests already in progress with the old one.

**4. Check:** `X-Backend` now also shows `:3004`.

To start four backends with `npm run start:3` in future, add `& PORT=3004 node --env-file=.env src/server.ts` to its line in `backend/package.json`, before `& wait`.

**How many backends can run?** Each one uses up to 12 database connections, and PostgreSQL allows 100, so up to 8 backends.

## 8. Remove a backend for good

Tell Nginx first, so it stops sending new requests there, then stop the backend.

**1.** Delete its line from `nginx.conf`.

**2.** Check and reload Nginx:

```bash
docker compose exec nginx nginx -t
docker compose exec nginx nginx -s reload
```

**3.** Stop the backend with Ctrl+C in its terminal, or `kill -INT $(lsof -t -iTCP:3004 -sTCP:LISTEN)`.

If you skip steps 1 and 2, nothing breaks. Nginx keeps trying the missing backend every 5 seconds, finds nothing there, and sends that request to another backend.

## 9. Demo and test commands

From `backend`, with everything running:

| Command | What it does |
| --- | --- |
| `npm run simulate` | A two-minute auction between Asha and Ravi. Open the link it prints. Each bid shows which backend handled it. Try stopping a backend halfway |
| `npm run load-test` | Sends 5,000 bids at one auction through Nginx, then checks that every answer matches what was saved. Adds 50 bidders and an auction to your data |
| `npm test` | Runs all the tests. Needs only Docker. It uses its own database, `bidhub_test`, and briefly starts backends on ports 3101 and 3102 |

## 10. Stop everything

1. Ctrl+C in each backend terminal and in the page's terminal.
2. Stop Docker's part, from the project folder:

```bash
docker compose stop
```

Your data is kept. Next time, start again from section 3.

`docker compose down` also removes the containers and keeps the data. **`docker compose down -v` deletes all the data.**

**To start again with clean data:** stop the backends, run `npm run db:seed` from `backend`, and start them again. This deletes all auctions and bids.

## 11. If something goes wrong

| Problem | What to do |
| --- | --- |
| `EADDRINUSE` on a port | Something is already using it. Run `lsof -i :3001`, with that port, to see what. Ctrl+Z only pauses a backend and keeps its port: use Ctrl+C |
| The page says "The server is not available" | No backend is running. Start them as in section 3 |
| http://localhost:8080 does not respond | Nginx is not running. Run `docker compose up -d --wait` |
| `ECONNREFUSED` on port 5432 | PostgreSQL is not running. Start Docker Desktop, then run `docker compose up -d --wait` |
| Bids fail with an error after pulling new code | The tables are out of date. Run `npm run db:push` from `backend` |
| Signing in fails right after setup | Run `npm run db:seed` from `backend` |
| Nginx is not using your `nginx.conf` change | Run `docker compose exec nginx nginx -t`, fix any error it shows, then reload |
| You want to see Nginx's own messages | Run `docker compose logs nginx` |
