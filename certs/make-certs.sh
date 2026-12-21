#!/usr/bin/env bash
# Creates every certificate BidHub needs. Run it from anywhere:
#
#   ./certs/make-certs.sh             the two CAs, the Nginx certificate, backend1 and backend2
#   ./certs/make-certs.sh backend3    also a certificate for another backend
#
# It only creates what is missing. To start again, delete the folders it made.
#
#   public/    Public Root CA, and the certificate Nginx shows to browsers
#   internal/  Internal Root CA, and the certificates backends show to Nginx
#   rogue/     A certificate from a CA Nginx does not trust, to test that it is refused
#
# Private keys (*.key) never leave this computer: Git ignores them.
set -euo pipefail
cd "$(dirname "$0")"

DAYS_CA=3650 # 10 years
# Apple refuses server certificates valid for more than 825 days, so stay under that.
DAYS_LEAF=397
# Every backend shows this name. Nginx checks it, so a certificate made for anything else fails.
BACKEND_NAME=backend.bidhub.internal

new_key() {
  # Elliptic-curve keys: as safe as long RSA keys, and much faster.
  openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out "$1" 2>/dev/null
  chmod 600 "$1"
}

# $1 folder, $2 name shown to people, $3 extra limits on what this CA may sign (optional)
new_ca() {
  local dir=$1 name=$2 limits=${3:-}
  if [[ -f $dir/ca.key ]]; then return; fi
  mkdir -p "$dir"
  new_key "$dir/ca.key"
  openssl req -x509 -new -key "$dir/ca.key" -sha256 -days $DAYS_CA \
    -subj "/O=BidHub/CN=$name" \
    -addext "basicConstraints=critical,CA:TRUE,pathlen:0" \
    -addext "keyUsage=critical,keyCertSign,cRLSign" \
    ${limits:+-addext "$limits"} \
    -out "$dir/ca.crt"
  echo "Created $name"
}

# $1 folder of the signing CA, $2 file name, $3 name shown to people, $4 names it is valid for
new_leaf() {
  local dir=$1 file=$2 name=$3 sans=$4
  if [[ -f $dir/$file.key ]]; then return; fi
  new_key "$dir/$file.key"
  openssl req -new -key "$dir/$file.key" -subj "/O=BidHub/CN=$name" -out "$dir/$file.csr"
  openssl x509 -req -in "$dir/$file.csr" -CA "$dir/ca.crt" -CAkey "$dir/ca.key" \
    -CAcreateserial -sha256 -days $DAYS_LEAF -out "$dir/$file.crt" \
    -extfile <(printf '%s\n' \
      "basicConstraints=critical,CA:FALSE" \
      "keyUsage=critical,digitalSignature" \
      "extendedKeyUsage=serverAuth" \
      "subjectAltName=$sans") 2>/dev/null
  rm "$dir/$file.csr"
  echo "Created $file certificate ($name)"
}

# The browser trusts this CA, so it could vouch for any website. The name constraint
# limits it to localhost: even if its key leaked, it could not fake a real site.
new_ca public "BidHub Public Root CA" \
  "nameConstraints=critical,permitted;DNS:localhost,permitted;IP:127.0.0.1/255.255.255.255,permitted;IP:0:0:0:0:0:0:0:1/FFFF:FFFF:FFFF:FFFF:FFFF:FFFF:FFFF:FFFF"
new_leaf public nginx "localhost" "DNS:localhost,IP:127.0.0.1,IP:::1"

# A separate CA for the inside, so a public certificate can never pass as a backend.
new_ca internal "BidHub Internal Root CA"
for backend in backend1 backend2 "$@"; do
  new_leaf internal "$backend" "$backend" "DNS:$BACKEND_NAME"
done

# Same name as a real backend, but signed by a CA Nginx has never heard of.
new_ca rogue "Rogue CA"
new_leaf rogue backend "rogue backend" "DNS:$BACKEND_NAME"

echo "Certificates are ready in $(pwd)"
