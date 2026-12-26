# API

Send requests to the Nginx gateway at `https://localhost`, which passes each one to one of the two backends. Requests and answers are JSON.

**Postman** must trust BidHub's Public Root CA: in Settings, then Certificates, turn on "CA certificates" and choose `certs/public/ca.crt`. Plain `http://localhost` only redirects to HTTPS. [The secure gateway](GATEWAY.md) explains the certificates.

**Rate limits,** per client IP: signing in and signing up together 10 a minute (5 at once), bids 10 a second (20 at once), everything else 50 a second (100 at once). Beyond that, the answer is `429`. The backends also limit each signed-in user to 10 bids every 10 seconds, whether or not the request came through Nginx ([in-app rate limiting](RATE-LIMIT.md)). Every answer has an `X-Backend` header that shows which backend handled it.

Nginx also adds an `X-Received-At` header to each request on its way to the backend: the time it arrived, in seconds. Bids are judged by that time, so a bid resent after a backend hung is not treated as late. Nginx replaces any value you send, so you cannot choose it from Postman.

- **Amounts are in paise.** ₹1,000 is `100000`.
- **Times are in UTC,** such as `2026-12-16T18:00:00.000Z`.

| Request | What it does | Sign-in needed |
| --- | --- | --- |
| `POST /api/signup` | Creates an account and signs in | No |
| `POST /api/login` | Signs in | No |
| `POST /api/logout` | Signs out | No |
| `GET /api/me` | Returns who is signed in | Yes |
| `GET /api/auctions` | Lists auctions, 18 at a time | No, except for `seller=me` and `bidder=me` |
| `POST /api/auctions` | Lists an item for auction | Yes |
| `GET /api/auctions/:id` | Returns an auction and its latest bids | No |
| `GET /api/auctions/:id/me` | Returns who is signed in | Yes |
| `POST /api/auctions/:id/bids` | Places a bid | Yes |
| `GET /health` | Shows that a backend is running: which one answered (`backend`), the client address it trusts (`clientIp`), and every forwarded address (`forwardedFor`) | No |

## Sign up

`POST /api/signup`

```json
{ "username": "kiran", "displayName": "Kiran Das", "password": "a-long-password" }
```

Creates the user, signs them in the same way as below, and returns `201`:

```json
{ "id": 4, "displayName": "Kiran Das" }
```

- `username`: 3 to 20 letters, digits or `_`. It is saved in lowercase.
- `displayName`: 2 to 30 characters, shown next to bids. Spaces around it are removed, and runs of spaces become one.
- `password`: 8 to 200 characters.

Usernames and display names are unique, ignoring case, so `asha` and `ASHA` count as the same. A taken one gives `409` with the code `USERNAME_TAKEN` or `DISPLAY_NAME_TAKEN`.

## Sign in

`POST /api/login`

```json
{ "username": "asha", "password": "bidhub123" }
```

Returns the user and sets the `bidhub_session` cookie. Browsers and Postman send it with later requests automatically.

```json
{ "id": 1, "displayName": "Asha" }
```

A wrong username and a wrong password both give `401` with the code `INVALID_CREDENTIALS`.

`POST /api/logout` clears the cookie and returns `204` with no content.

`GET /api/me` returns who is signed in, or `401` if nobody is:

```json
{ "id": 1, "displayName": "Asha" }
```

## List auctions

`GET /api/auctions?status=live&page=1` returns one page of 18 auctions, with no bids. It does not update live. Open an auction for that.

| Query | Meaning |
| --- | --- |
| `status` | `all` (the default), `live` (open, or finishing its last 2 seconds), `scheduled` or `ended` |
| `page` | Which page, starting at `1` (the default) |
| `seller=me` | Only the signed-in user's own auctions. Gives `401` if nobody is signed in |
| `bidder=me` | Only auctions the signed-in user has bid in. Gives `401` if nobody is signed in |

Live auctions come first, the soonest to end first, then scheduled ones, the soonest to end first, then ended ones, the most recent first.

```json
{
  "auctions": [
    {
      "id": 1,
      "itemName": "Vintage camera",
      "startingPricePaise": 100000,
      "minIncrementPaise": 10000,
      "currentBidPaise": 120000,
      "startsAt": "2026-12-16T04:51:08.150Z",
      "endsAt": "2026-12-17T04:51:08.150Z",
      "status": "OPEN",
      "leaderId": 1,
      "leaderName": "Asha"
    }
  ],
  "counts": { "all": 26, "live": 19, "scheduled": 6, "ended": 1 },
  "page": 1,
  "pageSize": 18
}
```

`counts` gives the number of auctions for each `status`, within the same `seller` or `bidder` filter. The other fields mean the same as below. `currentBidPaise`, `leaderId` and `leaderName` are `null` until someone bids.

## List an item

`POST /api/auctions`

```json
{
  "itemName": "Brass telescope",
  "description": "Working, with its original case.",
  "startingPricePaise": 250000,
  "minIncrementPaise": 10000,
  "startsAt": "2026-12-16T05:00:00.000Z",
  "endsAt": "2026-12-17T05:00:00.000Z"
}
```

The signed-in user becomes the seller. Returns `201` with the new auction's id:

```json
{ "id": 6 }
```

- `itemName`: 2 to 80 characters. `description` is optional, up to 1,000 characters.
- Both prices are whole paise above 0, up to ₹10 crore.
- The start may be up to a minute in the past, to allow for clock differences. The auction must run for at least a minute and at most 30 days. Otherwise the answer is `400` with the code `INVALID_TIMES`.

An auction cannot be changed or deleted once listed.

## Get an auction

`GET /api/auctions/1`

```json
{
  "id": 1,
  "itemName": "Vintage camera",
  "description": "A working 1970s film camera with its leather case.",
  "sellerId": null,
  "startingPricePaise": 100000,
  "minIncrementPaise": 10000,
  "startsAt": "2026-12-16T04:51:08.150Z",
  "endsAt": "2026-12-17T04:51:08.150Z",
  "version": 1,
  "currentBidPaise": 100000,
  "leaderId": 1,
  "leaderReceivedAt": "2026-12-16T04:51:09.790Z",
  "status": "OPEN",
  "leaderName": "Asha",
  "nextMinimumPaise": 110000,
  "recentBids": [
    {
      "id": 1,
      "bidderName": "Asha",
      "amountPaise": 100000,
      "createdAt": "2026-12-16T04:51:09.793Z"
    }
  ],
  "serverTime": "2026-12-16T04:51:09.811Z"
}
```

| Field | Meaning |
| --- | --- |
| `status` | Worked out from the time when you ask: `SCHEDULED`, `OPEN`, `FINALIZING` (the 2 seconds after the end, while bids that arrived in time finish saving) or `CLOSED` |
| `description` | The seller's description, or `null` |
| `sellerId` | The user who listed it, or `null` for auctions added by the seed script |
| `version` | Goes up with every accepted bid. A higher version is newer |
| `currentBidPaise`, `leaderId`, `leaderName` | `null` until someone bids. Once `CLOSED`, the leader is the winner |
| `recentBids` | The latest 20 accepted bids, newest first |
| `serverTime` | Lets a page correct its countdown |

## See who is signed in, for one auction

`GET /api/auctions/1/me`

```json
{ "id": 1, "displayName": "Asha", "hasBid": true }
```

`hasBid` says whether this user has an accepted bid in this auction.

## Place a bid

`POST /api/auctions/1/bids`

```json
{ "amountPaise": 100000 }
```

**Sending the same bid again is safe.** If the first copy was saved, the second is refused, with `ALREADY_LEADING`, or `BID_TOO_LOW` if someone has outbid you since. So it never counts twice, but its answer does not say that the first copy was accepted. Check `recentBids` to find out.

For the same reason, Nginx may send a bid to a second backend by itself, if the first one fails while handling it.

The bidder always comes from the session cookie. A bidder id in the request is ignored.

**Each bidder may send 10 bids every 10 seconds**, counted by each backend, or in total when the backends share Redis, whatever their answers. The 11th gets `429` with `Retry-After`, and is not judged. Every counted answer has `RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset` headers. See [in-app rate limiting](RATE-LIMIT.md).

Every bid that was judged returns `200`, whether it was accepted or not:

```json
{ "status": "ACCEPTED" }
```

```json
{
  "status": "REJECTED",
  "code": "BID_TOO_LOW",
  "message": "The minimum next bid is ₹1,600."
}
```

| Code | Why the bid was rejected |
| --- | --- |
| `BID_TOO_LOW` | It is below the minimum, which the message gives |
| `ALREADY_LEADING` | This bidder is already the highest |
| `AUCTION_NOT_STARTED` | It arrived before the start time |
| `AUCTION_ENDED` | It arrived at or after the end time |
| `OWN_AUCTION` | The bidder is the seller |

A bid is accepted if it is at least the minimum. There is one exception: a bid of exactly the current amount is accepted, and takes the lead, if it reached Nginx before the leading bid did (`leaderReceivedAt`). This happens when a failing backend delayed it. A higher bid that was already accepted is never undone.

## Errors

Errors contain a `message`, and some also have a `code`.

| Status | When |
| --- | --- |
| `400` | A field is missing or invalid, or the JSON is broken. A new auction's times are wrong (`INVALID_TIMES`) |
| `401` | Nobody is signed in (`UNAUTHENTICATED`), or the sign-in details are wrong |
| `404` | The auction does not exist |
| `409` | The username or display name is taken (`USERNAME_TAKEN`, `DISPLAY_NAME_TAKEN`) |
| `500` | Something went wrong on the server, for example the database is down. Sending the bid again is safe |
| `429` | Too many requests (`RATE_LIMITED`): from your IP, says Nginx, or bids from your account, says the backend. The backend's answer has `Retry-After`, the seconds to wait |
| `502` | Nginx could not reach any backend, or none passed its certificate check |

```json
{ "message": "Check these fields: amountPaise." }
```

## Live updates

Connect with a Socket.IO client to `https://localhost`, using WebSocket only. The default first sends several separate requests, which Nginx could spread over different backends. This connection only delivers news. Bids are always placed with the request above.

| Event | Direction | Content |
| --- | --- | --- |
| `auction:join` | To the server | The auction's id, such as `1` |
| `auction:snapshot` | To you, right after joining | The auction, or `null` if it does not exist |
| `auction:update` | To everyone watching, after each accepted bid | The auction |

Both events from the server contain the same fields as `GET /api/auctions/:id`.

- Updates can arrive in the wrong order, because they may come from different backends. Keep the one with the highest `version`.
- No update is sent when an auction opens or closes. Work out the status from `startsAt`, `endsAt` and the server's time, as described for `status` above.
- If a backend stops, its viewers' connections close. Reconnect, then send `auction:join` again to get the current state. The Socket.IO client reconnects by itself.

```js
import { io } from 'socket.io-client'

const socket = io('https://localhost', { transports: ['websocket'] })
socket.on('connect', () => socket.emit('auction:join', 1))
socket.on('auction:snapshot', (auction) => console.log(auction))
socket.on('auction:update', (auction) => console.log(auction))
```
