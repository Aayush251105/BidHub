# The secure Nginx gateway

Nginx is BidHub's only way in. It encrypts traffic from browsers, opens a new encrypted connection to each backend and checks the backend's certificate, sends each request to the less busy of two backends, moves traffic away from a backend that fails, and limits how fast each IP can send requests.

```
                HTTPS, Public Root CA                    HTTPS, Internal Root CA
Browser ───────────────────────────→ Nginx (443) ──────────────────────────→ backend1 (3001) ─┐
                                      │  least connections                                    ├──→ PostgreSQL
                                      │  failover, rate limits ────────────→ backend2 (3002) ─┘
                                      └─ serves the page itself
```

| File | What it holds |
| --- | --- |
| [`nginx.conf`](../nginx.conf) | HTTPS on both sides, load balancing, failover, headers, rate limits |
| [`certs/make-certs.sh`](../certs/make-certs.sh) | Creates both CAs and every certificate |
| [`compose.yaml`](../compose.yaml) | Runs Nginx and PostgreSQL, and restarts them by themselves |
| [`backend/package.json`](../backend/package.json) | `start:backend1`, `start:backend2`: each backend with its own certificate |
| [`test-gateway.sh`](../test-gateway.sh) | Proves the required scenarios |

## The certificates

| Certificate | Signed by | Used by | Valid for |
| --- | --- | --- | --- |
| `certs/public/ca.crt`, Public Root CA | Itself | Your browser, to trust Nginx | Can only sign for `localhost` (see below) |
| `certs/public/nginx.crt` | Public Root CA | Nginx, shown to browsers | `localhost`, `127.0.0.1`, `::1` |
| `certs/internal/ca.crt`, Internal Root CA | Itself | Nginx, to check the backends | |
| `certs/internal/backend1.crt`, `backend2.crt` | Internal Root CA | The backends, shown to Nginx | `backend.bidhub.internal` |
| `certs/rogue/backend.crt` | Rogue CA, which Nginx does not trust | Only the wrong-certificate test | `backend.bidhub.internal` |

- **Two separate CAs**, so a public certificate can never pass as a backend, and the other way round.
- **The Public Root CA can only sign for `localhost`** (a name constraint). Your computer will trust it, so this matters: even if its key leaked, nobody could use it to fake a real website.
- **Private keys stay on your computer.** Git ignores `*.key`. Nginx gets only its own key and the internal CA's certificate, never a CA's key.
- Server certificates last 397 days, because Apple refuses longer ones. The CAs last 10 years.

## Set up

You need everything from [Running BidHub](RUNNING.md), section 1. From the project folder:

**1. Create the certificates** (only what is missing is created):

```bash
./certs/make-certs.sh
```

**2. Trust the Public Root CA on your Mac.** It asks for your password:

```bash
sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain certs/public/ca.crt
```

Safari and Chrome use this. Firefox keeps its own list: in Firefox, open `about:config` and set `security.enterprise_roots.enabled` to `true`. Quit and reopen the browser.

**3. Build the page**, which Nginx serves:

```bash
cd frontend
npm install
npm run build
cd ..
```

**4. Start Nginx and PostgreSQL:**

```bash
docker compose up -d --wait
```

**5. Start the two backends**, from `backend`:

```bash
npm run start:2
```

**6. Open https://localhost.** The padlock shows, with no warning. Sign in with `asha`, `ravi` or `meera`, password `bidhub123`.

**Postman** does not use your Mac's list. In Postman, open Settings, then Certificates, turn on "CA certificates" and choose `certs/public/ca.crt`. Then send requests to `https://localhost`.

## How each requirement is met

| Requirement | How | Where |
| --- | --- | --- |
| Public HTTPS | Nginx listens on 443 with its certificate. TLS 1.2 and 1.3 only. Port 80 redirects to HTTPS | `nginx.conf`, the `listen 443 ssl` server |
| Browser trusts the Root CA | The Public Root CA is added to the Mac's System keychain | Set up, step 2 |
| Internal HTTPS | `proxy_pass https://backends`: a new TLS connection to the backend. The backends refuse plain HTTP | `nginx.conf`, `proxy_ssl_*` lines |
| Backend certificates checked | `proxy_ssl_verify on`, against the Internal Root CA, for the name `backend.bidhub.internal` | `nginx.conf` |
| Least connections | `least_conn`, with counts shared by every Nginx worker process (`zone`) | `nginx.conf`, `upstream` |
| Failover | Down, refused, timed out, failed certificate check, or "503 stopping": the request goes to the other backend (`proxy_next_upstream`). After 3 failures in 5 seconds, the backend is skipped for 5 seconds, then tried again (`max_fails`, `fail_timeout`) | `nginx.conf`, `upstream` and `proxy_next_upstream` |
| Headers | `Host`, `X-Forwarded-For` (every address so far, plus the client's), `X-Real-IP`, `X-Forwarded-Proto`. The backend trusts only the address Nginx added | `nginx.conf`; `trustProxy` in `backend/src/app.ts` |
| Rate limit per IP | Separate limits for signing in, bidding and everything else. Too many gets `429` | `nginx.conf`, `limit_req_zone` |
| Recovers after a restart | Docker restarts Nginx and PostgreSQL. Nginx looks up the backends again by itself (`resolve`) | `compose.yaml`, `nginx.conf` |

### Rate limits

| Requests | Allowed per IP | Burst allowed straight away |
| --- | --- | --- |
| `POST /api/login` and `POST /api/signup`, together | 10 a minute | 5 |
| Bids | 10 a second | 20 |
| Everything else | 50 a second | 100 |

The answer to too many requests is `429` with `{"code":"RATE_LIMITED","message":"Too many requests. Please wait a moment and try again."}`.

**On a Mac, Nginx sees every request from your own computer as one IP** (Docker's, such as `172.18.0.1`), so all your browser tabs share the limits. The test script uses a container with its own IP to show that limits are per IP.

**Port 8443** is the same gateway without rate limits, for the load test, which sends 5,000 bids from one IP. It is open only on `127.0.0.1`. A real deployment would not have it.

## Test it

### All at once

Stop any backends you started, keep Docker running, then from the project folder:

```bash
./test-gateway.sh
```

It starts and stops the backends itself and takes about 2 minutes. Expected ending: `Passed: 9, failed: 0`.

| Scenario | What the script does | Expected |
| --- | --- | --- |
| Normal load | 10 requests | Both backends answer |
| Least connections | Holds 10 live connections open on backend1, then sends 10 requests | All 10 go to backend2. Round robin would split them 5 and 5 |
| Stop backend1 | Stops it, sends 10 requests | All go to backend2 |
| Stop backend2 | Stops it, sends 10 requests | All go to backend1 |
| backend1 shows the wrong certificate | Starts backend1 with the rogue certificate. It is up: asked directly, it answers | All 10 go to backend2. Nginx's log says `upstream SSL certificate verify error` |
| Rate limit | 12 sign-ins at once from your computer, then 1 from a container | Some `429` for your computer. The container gets `401`: it reached the backend |
| Restart everything | Restarts Docker and both backends | Both backends answer, with no config change |

After it runs, sign-ins from your computer stay limited for about a minute.

### By hand

`/health` says which backend answered, the client IP it was given, and every forwarded address:

```bash
curl --cacert certs/public/ca.crt https://localhost/health
# {"status":"ok","backend":"backend1","clientIp":"172.18.0.1","forwardedFor":"172.18.0.1"}
```

| Scenario | Steps | Expected |
| --- | --- | --- |
| Normal load | Run the `curl` above several times | `backend` changes between `backend1` and `backend2` |
| Stop backend1 | `kill -INT $(lsof -t -iTCP:3001 -sTCP:LISTEN)`, then the `curl` again | Always `backend2`. Start it again with `npm run start:backend1` from `backend` |
| Stop backend2 | The same with port 3002 | Always `backend1`. Start it again with `npm run start:backend2` |
| Wrong certificate | Stop backend1, then `npm run start:rogue` from `backend`. Run the `curl` again, then `docker compose logs nginx \| grep verify` | Always `backend2`. The log shows `upstream SSL certificate verify error`. Stop it, then `npm run start:backend1` |
| Headers | `curl --cacert certs/public/ca.crt -H 'X-Forwarded-For: 6.6.6.6' https://localhost/health` | `forwardedFor` is `6.6.6.6, 172.18.0.1`, but `clientIp` stays `172.18.0.1`: a client cannot choose its own IP |
| Rate limit | Send 12 sign-ins quickly, in Postman's Runner or with `curl` in a loop | The first 6 or so get `401`, the rest `429` |
| No CA, no trust | `curl https://localhost/health`, without `--cacert` | It refuses: "unable to get local issuer certificate" |
| Browser warning | Remove the CA (below), quit and reopen the browser, open https://localhost | "Your connection is not private". Add the CA again to fix it |
| Restart everything | `docker compose restart`, Ctrl+C the backends, `npm run start:2` | https://localhost works again, with nothing changed |

## Remove the CA

When you have finished, or to see the browser warning:

```bash
sudo security delete-certificate -c "BidHub Public Root CA" /Library/Keychains/System.keychain
```

Quit and reopen the browser: it remembers certificates while open.

## If something goes wrong

| Problem | What to do |
| --- | --- |
| The browser warns about the certificate | Trust the CA (set up, step 2), then quit and reopen the browser. In Firefox, also set `security.enterprise_roots.enabled` |
| `502 Bad Gateway` | No backend is running, or none passes the certificate check. Start them with `npm run start:2`, then run `docker compose logs nginx` |
| A blank page, or Nginx's welcome page | The page is not built. Run `npm run build` in `frontend` |
| `429 Too many requests` | Wait a minute. Use port 8443 for load tests |
| Nginx does not start: "cannot load certificate" | Run `./certs/make-certs.sh`, then `docker compose up -d` |
| A backend exits with `ENOENT` and a `.crt` path | Same: run `./certs/make-certs.sh` |
| Port 80 or 443 is busy | Another web server is running on your Mac. Stop it, or change the ports in `compose.yaml` |
| You remade the CA | Trust the new `certs/public/ca.crt` again, and restart Nginx: `docker compose restart nginx` |
