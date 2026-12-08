#!/usr/bin/env bash
# TEST ONLY. Prepares the local Dex stand-in (compose.yaml): a throwaway test CA and a certificate for
# idp.localhost, a random client secret, and runtime/dex.yaml with the stack's redirect URI. Everything goes to
# runtime/, which git ignores. Prints nothing secret. Run from anywhere:  bash deploy/test/sso/setup.sh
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
cd "$OUT"  # relative names: the Windows openssl in Git Bash does not take /d/... paths
if [[ ! -s ca.pem ]]; then
  openssl req -x509 -newkey rsa:2048 -nodes -days 30 -subj "/CN=EQMS SSO test CA" -keyout ca-key.pem -out ca.pem 2>/dev/null
  openssl req -newkey rsa:2048 -nodes -subj "/CN=idp.localhost" -keyout idp-key.pem -out idp.csr 2>/dev/null
  printf 'subjectAltName=DNS:idp.localhost
extendedKeyUsage=serverAuth
' > idp.ext
  openssl x509 -req -in idp.csr -CA ca.pem -CAkey ca-key.pem -CAcreateserial -days 30 -extfile idp.ext     -out idp.pem 2>/dev/null
  rm -f idp.csr idp.ext ca.srl
fi
[[ -s "$OUT/client-secret" ]] || openssl rand -hex 24 > "$OUT/client-secret"
secret=$(cat "$OUT/client-secret")
sed -e "s|__CLIENT_SECRET__|$secret|" -e "s|__REDIRECT_URI__|${public_url%/}/api/v1/auth/sso/callback|" \
  "$HERE/dex.template.yaml" > "$OUT/dex.yaml"
# Dex runs as a non-root user inside its container: the files it reads must be readable there.
chmod 644 "$OUT/dex.yaml" "$OUT/idp.pem" "$OUT/idp-key.pem" "$OUT/ca.pem"
echo "Dex test stand-in ready in deploy/test/sso/runtime (issuer https://idp.localhost:5556/dex)"
