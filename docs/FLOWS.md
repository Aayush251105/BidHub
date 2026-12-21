# How BidHub works, step by step

Two diagrams: opening the auction page (sign in, then joining the live room), and placing a bid. Every request from the browser goes through Nginx, which picks any backend. No backend remembers anything about a user, so each request can land on a different one.

## 1. Opening the auction page

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant N as Nginx
    participant S as Backend (any)
    participant DB as Postgres

    Note over B,DB: Who am I?
    B->>N: GET /api/auctions/1/me (cookie, if any)
    N->>S: passes it to any backend
    alt no cookie, or the signature does not match
        S-->>B: 401
        Note over B: shows the login page
        B->>N: POST /api/login { username, password }
        N->>S: any backend
        S->>DB: find the user by username
        DB-->>S: password hash (salt:hash)
        Note over S: scrypt(password, salt), compare with the hash
        S-->>B: 200 + Set-Cookie (signed user id)
        B->>N: GET /api/auctions/1/me (with the cookie)
        N->>S: any backend
    end
    Note over S: checks the cookie's signature
    S-->>B: 200 { id, displayName }

    Note over B,DB: Live connection
    B->>N: HTTP request with Upgrade: websocket
    N->>S: any backend (this one now keeps the connection)
    S-->>B: 101 Switching Protocols
    S-->>B: Socket.IO open message (connection id)
    B->>S: auction:join (auction id)
    Note over S: join the room first, so a bid accepted meanwhile is not missed
    S->>DB: repeatable read: auction, leader, latest 20 bids
    DB-->>S: the view
    S-->>B: auction:snapshot (only to this viewer)
    Note over B: shows the page, works out the clock offset from serverTime
```

## 2. Placing a bid

```mermaid
sequenceDiagram
    autonumber
    participant B as Bidder's browser
    participant N as Nginx
    participant A as Backend A (got the bid)
    participant DB as Postgres
    participant C as Backend C (other viewers)
    participant V as Other viewers

    B->>N: POST /api/auctions/1/bids { amountPaise } + cookie
    Note over N: keeps a copy, in case it must resend, and stamps X-Received-At
    N->>A: round robin picks a backend
    Note over A: checks the cookie and the body, takes receivedAt from X-Received-At
    Note over A: early check against the remembered price: refuse if clearly too low or too late
    Note over A: waits in the pool's line if all 10 connections are busy
    Note over A: got a connection: early check again, before BEGIN

    A->>DB: BEGIN
    A->>DB: select the auction ... for update (the lock)
    Note over DB: other bids on this auction wait here
    DB-->>A: the latest auction row
    Note over A: judge: started? ended at receivedAt? already leading? at least the minimum?
    opt accepted
        A->>DB: insert into bids
        A->>DB: update the auction (price, leader, version + 1)
    end
    A->>DB: COMMIT (frees the lock)
    A-->>B: 200 { ACCEPTED } or { REJECTED, code, message }

    opt accepted: the live update
        A->>DB: repeatable read: auction, leader, latest 20 bids
        DB-->>A: the view
        A-->>B: auction:update to A's viewers in the room
        A->>DB: NOTIFY with the same view (via the adapter)
        A->>DB: NOTIFY with the new price, for the other servers' early check
        DB-->>C: delivers it to every server that LISTENs
        C-->>V: auction:update to C's viewers (no database read)
        Note over B,V: each page keeps it only if the version is newer
    end
```

The bidder's own update arrives over their WebSocket, which may be on a different backend from the one that took the bid. The diagram shows it on A to keep it short.

## When something goes wrong

| What fails | What happens |
| --- | --- |
| The backend crashes or stops during a bid | Nginx resends the bid to another backend. A copy can't count twice: it finds the bidder already leading, or below the new minimum |
| The backend hangs without answering | After 6 seconds Nginx resends the bid to another backend. It keeps its original arrival time, so it still counts if it arrived before the end |
| The backend holding the lock goes quiet | Postgres ends its transaction after 5 seconds and rolls it back, so the next bid gets the lock |
| No answer within 10 seconds | The page says to check the latest bids to see if the bid counted |
| A viewer's backend stops | The page reconnects through Nginx to another backend and gets a fresh snapshot |
