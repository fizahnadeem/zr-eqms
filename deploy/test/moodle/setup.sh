#!/usr/bin/env bash
# TEST ONLY. Prepares the local Moodle stand-in (compose.yaml): a throwaway test CA, a certificate for
# moodle.localhost and a random admin password, all in runtime/ (git-ignored). Prints nothing secret.
set -euo pipefail
umask 077
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
VM="$HERE/../../vm"
OUT="$HERE/runtime"
mkdir -p "$OUT"
export MSYS_NO_PATHCONV=1
public_url=$(sed -n 's/^PUBLIC_URL=//p' "$VM/.env" | tail -n1 | tr -d '\r"')
case "$public_url" in
  https://*.localhost|https://*.localhost:*) ;;
  *) echo "refused: PUBLIC_URL must be a *.localhost address (this is a local test stand-in)" >&2; exit 1 ;;
esac
cd "$OUT"
if [[ ! -s ca.pem ]]; then
  openssl req -x509 -newkey rsa:2048 -nodes -days 30 -subj "/CN=EQMS Moodle test CA" -keyout ca-key.pem -out ca.pem 2>/dev/null
  openssl req -newkey rsa:2048 -nodes -subj "/CN=moodle.localhost" -keyout moodle-key.pem -out moodle.csr 2>/dev/null
  printf 'subjectAltName=DNS:moodle.localhost\nextendedKeyUsage=serverAuth\n' > moodle.ext
  openssl x509 -req -in moodle.csr -CA ca.pem -CAkey ca-key.pem -CAcreateserial -days 30 -extfile moodle.ext -out moodle.pem 2>/dev/null
  rm -f moodle.csr moodle.ext ca.srl
fi
[[ -s admin-password ]] || printf 'Mt-%s' "$(openssl rand -hex 12)" > admin-password
chmod 644 moodle.pem moodle-key.pem ca.pem admin-password
chmod 777 .
echo "Moodle test stand-in ready in deploy/test/moodle/runtime (https://moodle.localhost:8443)"
