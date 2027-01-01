#!/usr/bin/env bash
# Security review (L2): on the VM, the standalone layout must say where Caddy listens. docker-compose.yml defaults to
# 127.0.0.1 (this computer only), so a VM .env without CADDY_BIND_ADDRESS=0.0.0.0 would quietly answer nobody.
# Used by release.sh and rollback.sh before they change anything:  bash scripts/require-bind.sh <deploy/vm dir>
set -euo pipefail
VM_DIR="${1:?usage: require-bind.sh <deploy/vm dir>}"
value() { sed -n "s/^$1=//p" "$VM_DIR/.env" 2>/dev/null | tail -n1 | tr -d "\"'\r"; }
mode="${EQMS_MODE:-$(value EQMS_MODE)}"
[[ "${mode:-standalone}" == standalone ]] || exit 0  # platform layout: the shared zr-platform Caddy listens
bind="$(value CADDY_BIND_ADDRESS)"
if [[ -z "$bind" ]]; then
  echo "CADDY_BIND_ADDRESS is not set in $VM_DIR/.env. On the VM set CADDY_BIND_ADDRESS=0.0.0.0 (docs/DEPLOY_GCP.md); stop" >&2
  exit 1
fi
