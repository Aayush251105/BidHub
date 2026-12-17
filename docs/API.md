# API

Send requests to Nginx at `http://localhost:8080`, which passes each one to one of the three backends. Requests and answers are JSON. Every answer has an `X-Backend` header that shows which backend handled it.

- **Amounts are in paise.** ₹1,000 is `100000`.
- **Times are in UTC,** such as `2026-12-16T18:00:00.000Z`.

| Request | What it does | Sign-in needed |
| --- | --- | --- |
| `POST /api/login` | Signs in | No |
| `POST /api/logout` | Signs out | No |
| `GET /api/auctions/:id` | Returns an auction and its latest bids | No |
| `GET /api/auctions/:id/me` | Returns who is signed in | Yes |
| `POST /api/auctions/:id/bids` | Places a bid | Yes |
| `GET /health` | Shows that the server is running | No |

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

## Get an auction

`GET /api/auctions/1`

```json
{
  "id": 1,
  "itemName": "Vintage camera",
  "startingPricePaise": 100000,
  "minIncrementPaise": 10000,
  "startsAt": "2026-12-16T04:51:08.150Z",
  "endsAt": "2026-12-17T04:51:08.150Z",
  "version": 1,
  "currentBidPaise": 100000,
  "leaderId": 1,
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
| `version` | Goes up with every accepted bid. A higher version is newer |
| `currentBidPaise`, `leaderId`, `leaderName` | `null` until someone bids. Once `CLOSED`, the leader is the winner |
| `recentBids` | The latest 20 accepted bids, newest first |
| `serverTime` | Lets a page correct its countdown |

## See who is signed in

`GET /api/auctions/1/me`

```json
{ "id": 1, "displayName": "Asha", "hasBid": true }
```

`hasBid` says whether this user has an accepted bid in this auction.

## Place a bid

`POST /api/auctions/1/bids`

```json
{
  "amountPaise": 100000,
  "idempotencyKey": "3f0c8a52-6b1e-4d7a-9c25-8e4f1a2b3c4d"
}
```

`idempotencyKey` is a UUID that you create for each new bid. If no answer arrives, send the same request again with the **same key**: you get the original answer, and the bid never counts twice. In Postman, use `{{$guid}}` to create a new key each time.

Because of this key, Nginx may also send a bid to a second backend by itself, if the first one fails while handling it.

The bidder always comes from the session cookie. A bidder id in the request is ignored.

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
| `IDEMPOTENCY_CONFLICT` | The key was already used for a different amount or auction |

## Errors

Errors contain a `message`, and some also have a `code`.

| Status | When |
| --- | --- |
| `400` | A field is missing or invalid, or the JSON is broken |
| `401` | Nobody is signed in (`UNAUTHENTICATED`), or the sign-in details are wrong |
| `404` | The auction does not exist |
| `500` | Something went wrong on the server, for example the database is down. Sending a bid again with the same key is safe |
| `502` | Nginx could not reach any backend |

```json
{ "message": "Check these fields: amountPaise, idempotencyKey." }
```

## Live updates

Connect with a Socket.IO client to `http://localhost:8080`, using WebSocket only. The default first sends several separate requests, which Nginx could spread over different backends. This connection only delivers news. Bids are always placed with the request above.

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

const socket = io('http://localhost:8080', { transports: ['websocket'] })
socket.on('connect', () => socket.emit('auction:join', 1))
socket.on('auction:snapshot', (auction) => console.log(auction))
socket.on('auction:update', (auction) => console.log(auction))
```
