# Running BidHub

How to start BidHub with two backends behind the Nginx gateway, check that it works, and add, stop or remove backends while it runs. [The secure gateway](GATEWAY.md) explains the HTTPS, certificate and rate-limit parts.

```
Browser ──HTTPS──→ Nginx (443) ──HTTPS──→ backend1 (3001) ─┐
                     │                 └→ backend2 (3002) ─┼──→ PostgreSQL (5432)
                     └─ serves the page
```

| Part | Port | Runs in |
| --- | --- | --- |
| Nginx, the gateway, which also serves the page | 443 (80 redirects to it) | Docker |
| Nginx without rate limits, for the load test only | 8443 | Docker |
| Backends | 3001, 3002 | Terminals |
| PostgreSQL | 5432 | Docker |
| Redis, for the shared bid limit, optional | 6379 | Docker |
| The page while you change it (Vite), optional | 5173 | A terminal |

## 1. What you need

- [Node 26](https://nodejs.org)
- [Docker Desktop](https://www.docker.com/products/docker-desktop/), open and running
- Free ports: 80, 443, 8443, 3001, 3002, 5432 and 6379 (and 5173 for Vite)

## 2. First time only

From the project folder:

```bash
./certs/make-certs.sh
sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain certs/public/ca.crt

cd frontend
npm install
npm run build

cd ../backend
npm install
cp .env.example .env

cd ..
docker compose up -d --wait

cd backend
npm run db:push
npm run db:seed
```

- `make-certs.sh` creates the certificates. The `security` line makes your Mac trust them: it asks for your password. See [the gateway guide](GATEWAY.md#set-up) for Firefox and Postman.
- `npm run build` builds the page that Nginx serves.
- `db:push` creates the tables.
- `db:seed` adds three users, `asha`, `ravi` and `meera`, all with the password `bidhub123`, and five auctions, each with a description: three open (the vintage camera, auction 1, runs for 24 hours), one that starts tomorrow, and one that has ended. Meera sells the cricket bat and the wristwatch, Ravi the keyboard and Asha the record. The camera has no seller.

After pulling new code, run `npm run db:push` from `backend` again in case the tables changed, and `npm run build` in `frontend` if the page changed.

## 3. Start everything

**Docker** (PostgreSQL, Redis and Nginx), from the project folder. It starts again by itself after a crash or when Docker starts, so skip this if it is already running:

```bash
docker compose up -d --wait
```

**The two backends**, from `backend`:

```bash
npm run start:2
```

Ctrl+C stops both.

Open https://localhost and sign in. To bid against yourself, sign in as another user in a private window.

### Or: each backend in its own terminal

This makes it easy to stop one backend and see what happens. Use it instead of `npm run start:2`:

```bash
# Terminal 1, from backend
npm run start:backend1

# Terminal 2, from backend
npm run start:backend2
```

### While changing code

- **Backend:** run `npm run dev` instead of `start:backend1`. It is backend1, restarting whenever you save a file.
- **Page:** run `npm run dev` in `frontend` and open http://localhost:5173. It shows your changes at once, and passes requests to Nginx. https://localhost keeps showing the last build until you run `npm run build` again.

## 4. Check that it works

| Check | How | Expected |
| --- | --- | --- |
| Nginx reaches the backends | Open https://localhost/health | `{"status":"ok","backend":"backend1",...}`, with no certificate warning |
| Requests are shared | Reload it a few times, or send `GET https://localhost/health` in Postman | `backend` changes between `backend1` and `backend2` |
| The page is live | Sign in at https://localhost | The price and a countdown, with no "Connection lost" warning |
| Everything at once | `./test-gateway.sh`, with the backends stopped | `Passed: 9, failed: 0` |

## 5. Stop one backend

**If each backend has its own terminal:** press Ctrl+C in that terminal.

**If you used `npm run start:2`:** Ctrl+C there would stop both. Instead, run this from any terminal, with the port you want to stop:

```bash
kill -INT $(lsof -t -iTCP:3002 -sTCP:LISTEN)
```

**What happens:**

- The backend finishes the bids it already started, within 10 seconds, then exits.
- Its viewers' pages show "Connection lost" for about a second, then reconnect through the other backend.
- Nginx sends new requests to the other backend.
- Nobody loses a bid.

**To see a crash instead,** use `kill -9 $(lsof -t -iTCP:3002 -sTCP:LISTEN)`. PostgreSQL undoes any bid it was halfway through saving, and Nginx sends that request to the other backend.

## 6. Start it again

From `backend`, `npm run start:backend2` (or `start:backend1`).

Nginx tries it again within 5 seconds and starts sending it requests. You do not need to change anything in Nginx.

## 7. Add a third backend

**1. Make its certificate**, from the project folder:

```bash
./certs/make-certs.sh backend3
```

**2. Start it**, from `backend`:

```bash
BACKEND_NAME=backend3 PORT=3003 TLS_CERT=../certs/internal/backend3.crt TLS_KEY=../certs/internal/backend3.key node --env-file=.env src/server.ts
```

It already receives live updates from the other backends, but Nginx does not know about it yet.

**3. Add it to Nginx.** In `nginx.conf`, add a line under the other two:

```nginx
  server host.docker.internal:3003 resolve max_fails=3 fail_timeout=5s;
```

**4. Check the file, then reload Nginx**, from the project folder:

```bash
docker compose exec nginx nginx -t
docker compose exec nginx nginx -s reload
```

The first command must end with "test is successful". If it does not, fix `nginx.conf` before reloading: until then, the old settings stay in use.

Reloading drops nothing. Nginx starts using the new list for new requests, and finishes the requests already in progress with the old one.

**5. Check:** `/health` now also shows `backend3`.

To start it with the others in future, add a `start:backend3` script to `backend/package.json` like the other two, and add `npm run start:backend3 &` to `start:2`.

**How many backends can run?** Each one uses up to 12 database connections, and PostgreSQL allows 100, so up to 8 backends.

## 8. Remove a backend for good

Tell Nginx first, so it stops sending new requests there, then stop the backend.

**1.** Delete its line from `nginx.conf`.

**2.** Check and reload Nginx:

```bash
docker compose exec nginx nginx -t
docker compose exec nginx nginx -s reload
```

**3.** Stop the backend with Ctrl+C in its terminal, or `kill -INT $(lsof -t -iTCP:3003 -sTCP:LISTEN)`.

If you skip steps 1 and 2, nothing breaks. Nginx keeps trying the missing backend every 5 seconds, finds nothing there, and sends that request to another backend.

## 9. Demo and test commands

From `backend`, with everything running:

| Command | What it does |
| --- | --- |
| `npm run simulate` | A two-minute auction between Asha and Ravi, through https://localhost. Open the link it prints. Each bid shows which backend handled it. Try stopping a backend halfway |
| `npm run load-test` | Sends 5,000 bids at one auction through port 8443, which has no rate limits, then checks that every answer matches what was saved. Adds 50 bidders and an auction to your data. Start the backends with `BID_RATE_LIMIT=1000000 npm run start:2` first, or their own bid limit refuses most bids |
| `npm test` | Runs all the tests. Needs only Docker. It uses its own database, `bidhub_test`, and Redis database 15, and briefly starts backends on ports 3101 and 3102 |

From the project folder, with the backends stopped: `./test-gateway.sh` proves the gateway's scenarios. See [the gateway guide](GATEWAY.md#test-it).

## 10. Stop everything

1. Ctrl+C in each backend terminal (and Vite's, if you started it).
2. Stop Docker's part, from the project folder:

```bash
docker compose stop
```

Your data is kept. Next time, start again from section 3.

`docker compose down` also removes the containers and keeps the data. **`docker compose down -v` deletes all the data.**

**To start again with clean data:** stop the backends, run `npm run db:seed` from `backend`, and start them again. Restarting them matters: each backend remembers the auctions' prices, and would keep refusing bids below the old ones.

## 11. If something goes wrong

| Problem | What to do |
| --- | --- |
| `EADDRINUSE` on a port | Something is already using it. Run `lsof -i :3001`, with that port, to see what. Ctrl+Z only pauses a backend and keeps its port: use Ctrl+C |
| The browser warns about the certificate | Trust the CA, as in section 2, then quit and reopen the browser |
| `502 Bad Gateway`, or the page says "The server is not available" | No backend is running, or none passes Nginx's certificate check. Start them as in section 3, then check `docker compose logs nginx` |
| https://localhost does not respond | Nginx is not running. Run `docker compose up -d --wait` |
| A blank page | The page is not built. Run `npm run build` in `frontend` |
| `429 Too many requests` | A rate limit. "Please try again in N seconds" is the backend's bid limit per user: wait that long. "Please wait a moment" is Nginx's limit per IP: wait a minute |
| `ECONNREFUSED` on port 5432 | PostgreSQL is not running. Start Docker Desktop, then run `docker compose up -d --wait` |
| A backend exits with `ENOENT` and a `.crt` path | The certificates are missing. Run `./certs/make-certs.sh` |
| Bids fail with an error after pulling new code | The tables are out of date. Run `npm run db:push` from `backend` |
| Bids are refused as too low after reseeding | The backends remember the old prices. Restart them |
| Signing in fails right after setup | Run `npm run db:seed` from `backend` |
| Nginx is not using your `nginx.conf` change | Run `docker compose exec nginx nginx -t`, fix any error it shows, then reload |
| You want to see Nginx's own messages | Run `docker compose logs nginx` |
