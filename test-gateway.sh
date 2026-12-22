#!/usr/bin/env bash
# Proves the gateway's required behaviour, one scenario at a time:
#
#   1. Normal load: requests go to both backends
#   2. Least connections: a busy backend gets fewer new requests
#   3. Stop backend1: everything goes to backend2
#   4. Stop backend2: everything goes to backend1
#   5. backend1 shows a certificate from the wrong CA: Nginx refuses it and uses backend2
#   6. Rate limit: one IP is slowed down, another IP is not
#   7. Restart everything: it works again with no config changes
#
# Needs: Docker running (docker compose up -d), certificates (certs/make-certs.sh),
# and nothing else on ports 3001 and 3002. It starts and stops the backends itself,
# and stops them at the end. The browser warning test is manual: see docs/GATEWAY.md.
set -uo pipefail
cd "$(dirname "$0")"

CA=certs/public/ca.crt
LOGS=$(mktemp -d)
PASSED=0
FAILED=0

pass() { echo "  ✅ $1"; PASSED=$((PASSED + 1)); }
fail() { echo "  ❌ $1"; FAILED=$((FAILED + 1)); }
title() { echo; echo "== $1"; }

port_of() { [[ $1 == backend2 ]] && echo 3002 || echo 3001; }

# $1 is a script in backend/package.json: backend1, backend2 or rogue.
start() {
  local port; port=$(port_of "$1")
  (cd backend && nohup npm run "start:$1" >"$LOGS/$1.log" 2>&1 &)
  for _ in $(seq 50); do
    lsof -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1 && return
    sleep 0.2
  done
  echo "  $1 did not start. Its log:"; cat "$LOGS/$1.log"; exit 1
}

# A gentle stop (Ctrl+C), then wait until the port is free.
stop() {
  local port; port=$(port_of "$1")
  kill -INT $(lsof -t -iTCP:"$port" -sTCP:LISTEN) 2>/dev/null
  for _ in $(seq 75); do
    lsof -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1 || return
    sleep 0.2
  done
}

# Sends $1 requests through Nginx and prints how many each backend answered,
# such as "backend1=5 backend2=5".
spread() {
  for _ in $(seq "$1"); do
    curl -s --cacert $CA https://localhost/health | grep -o '"backend":"[a-z0-9]*"' | cut -d'"' -f4
  done | sort | uniq -c | awk '{ printf "%s=%s ", $2, $1 }'
}

# Nginx skips a failed backend for 5 seconds. Wait that out, so each scenario starts fresh.
settle() { sleep 6; }

echo "Logs go to $LOGS"
if ! curl -s -o /dev/null --cacert $CA https://localhost/; then
  echo "Nginx is not answering on https://localhost. Run: docker compose up -d"; exit 1
fi
if lsof -iTCP:3001 -sTCP:LISTEN >/dev/null 2>&1 || lsof -iTCP:3002 -sTCP:LISTEN >/dev/null 2>&1; then
  echo "Something is already using port 3001 or 3002. Stop your backends first."; exit 1
fi

title "1. Normal load: both backends answer"
start backend1; start backend2; settle
result=$(spread 10); echo "  10 requests: $result"
[[ $result == *backend1=* && $result == *backend2=* ]] && pass "Both backends served requests" || fail "Expected both backends"

title "2. Least connections: new requests avoid the busy backend"
# Make backend1 busy: with backend2 stopped, 10 live connections must all go to backend1.
stop backend2
(cd backend && NODE_EXTRA_CA_CERTS=../$CA node --input-type=module -e "
  import { io } from 'socket.io-client'
  for (let i = 0; i < 10; i++) io('https://localhost', { transports: ['websocket'] })
  setTimeout(() => process.exit(0), 20_000)
" >"$LOGS/sockets.log" 2>&1 &)
sleep 3
start backend2; settle
result=$(spread 10); echo "  backend1 holds 10 live connections. 10 new requests: $result"
# Round robin would send 5 to each. Least connections sends them to the idle backend.
[[ $result == "backend2=10 " ]] && pass "All new requests went to backend2, which had fewer connections" \
  || fail "Expected all 10 on backend2"
sleep 15 # let the live connections close

title "3. Stop backend1: all traffic goes to backend2"
stop backend1
result=$(spread 10); echo "  10 requests: $result"
[[ $result == "backend2=10 " ]] && pass "backend2 served everything" || fail "Expected backend2=10"
start backend1; settle

title "4. Stop backend2: all traffic goes to backend1"
stop backend2
result=$(spread 10); echo "  10 requests: $result"
[[ $result == "backend1=10 " ]] && pass "backend1 served everything" || fail "Expected backend1=10"
start backend2; settle

title "5. backend1 shows a certificate from a CA Nginx does not trust"
# Counted rather than searched by time: Docker's clock on a Mac can fall behind after sleep.
cert_errors() { docker compose logs nginx 2>&1 | grep -c "upstream SSL certificate verify error"; }
before=$(cert_errors)
stop backend1; start rogue
# It is up and answering. Only its certificate is wrong.
direct=$(curl -sk https://127.0.0.1:3001/health)
echo "  Asked directly, ignoring certificates: $direct"
result=$(spread 10); echo "  10 requests through Nginx: $result"
[[ $result == "backend2=10 " ]] && pass "Nginx refused backend1 and used backend2" || fail "Expected backend2=10"
# Docker can take a few seconds to collect what Nginx writes, so look again for up to 10.
found=no
for attempt in 1 2 3 4 5; do
  sleep 2
  (( $(cert_errors) > before )) && found=yes && break
done
if [[ $found == yes ]]; then
  pass "Nginx's log says why: upstream SSL certificate verify error"
else
  fail "Expected 'upstream SSL certificate verify error' in Nginx's log"
fi
stop backend1; start backend1; settle

title "6. Rate limit per IP"
# Signing in allows 10 a minute, with up to 5 at once. Send 12 straight away.
codes=$(for _ in $(seq 12); do
  curl -s -o /dev/null -w '%{http_code}\n' --cacert $CA -X POST https://localhost/api/login \
    -H 'content-type: application/json' -d '{"username":"nobody","password":"wrong"}'
done | sort | uniq -c | awk '{ printf "%s×%s ", $2, $1 }')
echo "  12 sign-ins from this computer: $codes"
[[ $codes == *429* ]] && pass "Extra sign-ins were refused with 429" || fail "Expected some 429 answers"
# Another client, in a container with its own IP, is not affected.
other=$(docker run --rm --network bidhub_default -v "$PWD/$CA:/ca.crt:ro" nginx:1.29-alpine \
  curl -s -o /dev/null -w '%{http_code}' --cacert /ca.crt --connect-to localhost:443:nginx:443 \
  -X POST https://localhost/api/login -H 'content-type: application/json' \
  -d '{"username":"nobody","password":"wrong"}')
echo "  The same sign-in from another IP: $other"
[[ $other == 401 ]] && pass "Another IP still gets through (401 means it reached the backend)" \
  || fail "Expected 401 from another IP"
echo "  (Sign-ins from this computer are limited for about a minute now.)"

title "7. Restart everything: it recovers with no config changes"
stop backend1; stop backend2
docker compose restart >/dev/null 2>&1
start backend1; start backend2
for _ in $(seq 30); do
  curl -s -o /dev/null --cacert $CA https://localhost/health && break
  sleep 1
done
settle
result=$(spread 10); echo "  10 requests: $result"
[[ $result == *backend1=* && $result == *backend2=* ]] && pass "Both backends served requests after the restart" \
  || fail "Expected both backends"

stop backend1; stop backend2
echo
echo "Passed: $PASSED, failed: $FAILED"
[[ $FAILED == 0 ]]
