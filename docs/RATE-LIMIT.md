# In-app rate limiting

Each signed-in user may place **10 bids every 10 seconds**. The 11th gets `429 Too Many Requests`. The limit lives inside the backend, so it works with or without Nginx in front.

Nginx already limits each IP address. The backend's limit adds what Nginx cannot know: **who the user is**. Through Nginx on one computer, every user looks like the same IP, and many people on one office or mobile network share an IP. The backend knows each bidder from their signed session cookie, so it counts each one separately.

## How a bid passes through it

```
POST /api/auctions/1/bids
  → @fastify/cookie reads the cookie
  → rate limit (onRequest hook)
       no valid cookie       → let through uncounted (the route answers 401)
       under the limit       → count it, add RateLimit-* headers, let through
       over the limit        → 429 + Retry-After; the route never runs
  → the body is read and checked, and the bid is judged
```

The hook runs before the body is read, so refusing a request costs almost nothing.

## The code

Each file has one job, in `backend/src/rate-limit`:

| File | Job |
| --- | --- |
| `limiter.ts` | The contract: any algorithm answers `take(key)` with `allowed`, `limit`, `remaining` and `resetSeconds` |
| `fixed-window.ts` | The algorithm, and where the counts are kept (this server's memory) |
| `keys.ts` | Who is counted: `bySignedInUser` gives `user:<id>` from the signed cookie, or nothing without one |
| `middleware.ts` | The HTTP part: `rateLimit(limiter, keyOf)` builds the hook that sets headers or answers 429 |
| `config.ts` | Reads the limit from `.env`, with defaults |

In `backend/src/app.ts` they are joined, and the hook is added to the bid route:

```ts
const bidRateLimit = rateLimit(createFixedWindow(bidLimitFromEnv()), bySignedInUser)

app.post('/api/auctions/:id/bids', { onRequest: bidRateLimit }, async (request, reply) => {
```

To limit another route, build another limiter with its own numbers and add it the same way.

## The algorithm: fixed window

Each user has a counter and the time their window started. A window starts with the user's first request and lasts 10 seconds. Up to 10 requests are allowed in it; the rest are refused until it ends, and then a new window starts at the next request.

- **Refused requests are not counted.** A user who keeps trying is not pushed further over, and gets the full 10 in the next window.
- **Every request counts, whatever the answer.** A bid refused as "already leading" or "too low", or with a broken body, still cost the server work.
- **Finished windows are forgotten,** at most once per window, so users who stop bidding do not stay in memory.
- **The wait is rounded up,** so a refused user is never told to wait 0 seconds.

## Decisions and trade-offs

**Algorithm.** The task asks for the simplest design that is easy to reason about.

| Algorithm | Why not chosen |
| --- | --- |
| **Fixed window** (chosen) | The simplest to write, explain and test. Its known weakness: up to twice the limit in a moment, across the end of one window and the start of the next |
| Token bucket | No window edge, and it allows a short burst then a steady pace. But two settings (bucket size and refill rate) and fractional tokens are harder to reason about |
| Sliding window log | Exact, but it keeps every request's time, so memory grows with the limit |
| Sliding window counter | Nearly exact with two counters, but it is an estimate and harder to explain |
| Leaky bucket | What Nginx already does in front of the backends |

Because the middleware depends only on the `take(key)` contract, a token bucket could replace the fixed window by changing `fixed-window.ts` alone.

**Key.** The signed-in user's id, from the session cookie.

- It is fair: each bidder has their own allowance, whichever network they are on.
- It cannot be faked, because the cookie is signed. A forged cookie is treated like no cookie, so nobody can use up another user's allowance.
- Requests without a valid cookie are not counted: the bid route refuses them with 401 anyway, and Nginx limits them by IP.
- The task suggests an app id. BidHub has no other apps calling it, so the user plays that role. A different key needs only a different function like `bySignedInUser`.

**Where the counts live.** In each backend's memory.

| Option | Why |
| --- | --- |
| **Memory** (chosen) | Simple and fast, with no extra service, as the task asks |
| Redis | Shared by all backends, so exact however many there are. The usual production choice, but an extra service to run |
| PostgreSQL | Shared, with no new service, but every limited request would write to the database the bids depend on |

**Where in Fastify.** An `onRequest` hook added per route: the limit is visible on the route it protects, and it refuses before the body is read. A `preHandler` hook could use the body, but would read it even for requests it refuses.

**Bad settings stop the server.** A limit of 0, a negative number, a fraction or text stops the backend from starting, rather than letting it run with no limit.

## Limitations

- **Each backend counts separately.** With 2 backends, a user can place up to 2 × 10 bids per 10 seconds, and up to N times the limit with N backends. Sharing the counts through Redis would fix this, by changing only where `fixed-window.ts` keeps them.
- **Up to twice the limit in a moment,** at a window edge: 10 at the end of one window and 10 at the start of the next. With 2 backends, the worst moment is 4 × the limit.
- **A restart forgets the counts.**
- **Only bids are limited in the app.** Signing in has no user yet, so it relies on Nginx's per-IP limit.

## Configure it

In `backend/.env`, or before the start command. Restart the backends after a change.

| Setting | Default | What it does |
| --- | --- | --- |
| `BID_RATE_LIMIT` | `10` | Bids each signed-in user may place per window, on each backend |
| `BID_RATE_WINDOW_SECONDS` | `10` | The length of the window, in seconds |

For example, a small limit that is easy to see in a demo:

```bash
BID_RATE_LIMIT=3 BID_RATE_WINDOW_SECONDS=60 npm run start:2
```

The load test sends about 100 bids per bidder in seconds, so start the backends with a high limit for it: `BID_RATE_LIMIT=1000000 npm run start:2`.

## Every answer says where the user stands

| Header | On | Meaning |
| --- | --- | --- |
| `RateLimit-Limit` | Every counted answer | The limit, such as `10` |
| `RateLimit-Remaining` | Every counted answer | Bids left in this window |
| `RateLimit-Reset` | Every counted answer | Seconds until the window restarts |
| `Retry-After` | 429 only | Seconds to wait before trying again |

The 429 body:

```json
{ "code": "RATE_LIMITED", "message": "Too many requests. Please try again in 8 seconds." }
```

**Two kinds of 429.** Through Nginx, a 429 can come from Nginx's per-IP limit or from the backend's per-user limit. The backend's has the `RateLimit-*` headers and says how many seconds to wait. Nginx's says "Please wait a moment" and has neither.

## Test it

**Automated,** from `backend`, with the database running:

```bash
npm test
```

| Test file | What it proves |
| --- | --- |
| `test/fixed-window.test.ts` | The counting on its own: exactly the limit, refused requests not counted, each user separate, the window edge, the 2× trade-off, memory cleanup |
| `test/rate-limit-middleware.test.ts` | The hook on a small app of its own: headers, 429 with `Retry-After`, the route not running, no cookie and forged cookies |
| `test/bid-rate-limit.test.ts` | The real bid route through the real app, with no Nginx: the 11th bid refused and never judged, other users unaffected, broken bodies counted, the settings |

Each file starts with the list of edge cases it covers.

**By hand, in Postman.** Postman must trust BidHub's CA: in Settings, then Certificates, turn on "CA certificates" and choose `certs/public/ca.crt`.

1. Start **one** backend with a small limit, so every request is counted in one place:
   ```bash
   cd backend
   BID_RATE_LIMIT=3 BID_RATE_WINDOW_SECONDS=60 npm run start:backend1
   ```
2. Sign in: `POST https://localhost:8443/api/login`, body (raw, JSON):
   ```json
   { "username": "asha", "password": "bidhub123" }
   ```
   Port 8443 is Nginx without its own rate limits, so any 429 comes from the backend. Postman keeps the session cookie.
3. Bid: `POST https://localhost:8443/api/auctions/1/bids`, body:
   ```json
   { "amountPaise": 500000 }
   ```
   Send it 4 times. The first 3 answer `200`, and the Headers tab shows `RateLimit-Remaining` going 2, 1, 0. The 4th answers `429` with `Retry-After`.
4. Sign in as `ravi` (step 2 with his name) and bid: `200`. Each user has their own allowance.
5. Sign in as `asha` again and wait for `Retry-After` to pass: her bids are allowed again.
6. To see the per-backend limitation, stop the backend and start both with `BID_RATE_LIMIT=3 BID_RATE_WINDOW_SECONDS=60 npm run start:2`. Asha can now place about 6 bids before a 429, because the requests are shared between two backends that count separately. The `X-Backend` header shows them taking turns, and `RateLimit-Remaining` going 2, 2, 1, 1, 0, 0.

**Without Nginx at all,** send the same requests, sign-in first, to `https://127.0.0.1:3001`. The cookie from `localhost` is not sent to `127.0.0.1`, so signing in again is needed. The backend's certificate is for Nginx's internal name, so turn off "SSL certificate verification" in each request's Settings tab.

If bids are refused for another reason, check the auction is still open (`GET https://localhost:8443/api/auctions/1`). `npm run db:seed` creates a fresh one, and deletes all data; restart the backends after it.
