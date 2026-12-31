#!/usr/bin/env bash
# Release by tag (rule 3.6): back up first, build images named after the tag, migrate, start, check health.
# The previous version's images stay on the VM, so scripts/rollback.sh can go back without a rebuild.
#
#   bash scripts/release.sh v0.6.0        (from deploy/vm, on the VM, as the user that runs Docker)
#
# Migrations only move forward. If a release ran a migration and must be undone, rollback.sh restores the
# backup this script took just before the release (it prints the file name).
set -euo pipefail
TAG="${1:?usage: release.sh <git tag>}"
VM_DIR="${EQMS_VM_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
# Bash reads a script while running it, and the checkout below replaces this file: run from a copy.
if [[ -z "${EQMS_VM_DIR:-}" ]]; then
  copy=$(mktemp)
  cp "${BASH_SOURCE[0]}" "$copy"
  EQMS_VM_DIR="$VM_DIR" exec bash "$copy" "$@"
fi
bash "$VM_DIR/scripts/require-bind.sh" "$VM_DIR"
REPO="$(cd "$VM_DIR/../.." && pwd)"
HISTORY="$VM_DIR/.release-history"
cd "$REPO"
[[ -z "$(git status --porcelain --untracked-files=no)" ]] || { echo "the checkout has local changes; stop" >&2; exit 1; }
git fetch --tags --quiet
git rev-parse -q --verify "refs/tags/$TAG" >/dev/null || { echo "no tag $TAG" >&2; exit 1; }

current=$(grep -E '^EQMS_VERSION=' "$VM_DIR/.env" | cut -d= -f2- || true)
echo "== backing up before the release (current version: ${current:-local})"
backup_line=$(bash "$VM_DIR/backup/backup.sh")
echo "$backup_line"
backup_file=$(sed -n 's/^backup ok: \([^ ]*\).*/\1/p' <<< "$backup_line")

echo "== building $TAG"
git -c advice.detachedHead=false checkout --quiet "$TAG"
# The test-only identity provider (AUTH-3) must never reach the VM: refuse a tag whose Compose files name it.
bash "$VM_DIR/scripts/check-test-services.sh"
# --pull: every release starts from the newest base images, and the Dockerfiles apply the distributions' security
# fixes on top (security review 2026-12).
docker build -q --pull -t "eqms-web:$TAG" frontend
docker build -q --pull --target runtime -t "eqms-api:$TAG" api
docker build -q --pull --target runtime -t "eqms-worker:$TAG" worker
# Standalone layout only: Caddy and PostgreSQL with security fixes (the platform layout uses the shared ones).
mode=$(sed -n "s/^EQMS_MODE=//p" "$VM_DIR/.env" | tr -d "\"'\r")
if [ "${EQMS_MODE:-${mode:-standalone}}" = standalone ]; then
  docker build -q --pull -t eqms-caddy:local deploy/vm/images/caddy
  docker build -q --pull -t eqms-db:local deploy/vm/images/db
fi

echo "== starting $TAG"
if grep -qE '^EQMS_VERSION=' "$VM_DIR/.env"; then
  sed -i "s/^EQMS_VERSION=.*/EQMS_VERSION=$TAG/" "$VM_DIR/.env"
else
  echo "EQMS_VERSION=$TAG" >> "$VM_DIR/.env"
fi
printf '%s %s %s %s\n' "$(date -u +%FT%TZ)" "${current:-local}" "$TAG" "$backup_file" >> "$HISTORY"
# shellcheck source=../lib.sh
source "$VM_DIR/lib.sh"
compose up -d --no-build
for _ in $(seq 1 30); do
  if bash "$VM_DIR/monitor/monitor.sh" >/dev/null 2>&1; then echo "release $TAG is live and healthy"; exit 0; fi
  sleep 5
done
echo "release $TAG started but checks still fail: bash monitor/monitor.sh; to go back: bash scripts/rollback.sh" >&2
exit 1
