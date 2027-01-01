#!/usr/bin/env bash
# Go back to the version before the last release (rule 3.6), using the images still on the VM.
#
#   bash scripts/rollback.sh               previous images only (the release ran no migration)
#   bash scripts/rollback.sh --restore     previous images and the backup taken just before the release
#                                          (needed when the release migrated the database; later data is lost)
set -euo pipefail
VM_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
HISTORY="$VM_DIR/.release-history"
bash "$VM_DIR/scripts/require-bind.sh" "$VM_DIR"
[[ -s "$HISTORY" ]] || { echo "no release history in $HISTORY" >&2; exit 1; }
read -r _ previous released backup_file < <(tail -n1 "$HISTORY")
echo "rolling back from $released to $previous"
for image in web api worker; do
  docker image inspect "eqms-$image:$previous" >/dev/null 2>&1 || { echo "image eqms-$image:$previous is gone; rebuild it" >&2; exit 1; }
done
sed -i "s/^EQMS_VERSION=.*/EQMS_VERSION=$previous/" "$VM_DIR/.env"
git -C "$VM_DIR/../.." -c advice.detachedHead=false checkout --quiet "$previous" 2>/dev/null || true
if [[ "${1:-}" == "--restore" ]]; then
  dest="${BACKUP_DIR:-${ZR_ROOT:-/srv/zr}/backups/eqms}"
  bash "$VM_DIR/backup/restore.sh" "$dest/$backup_file"
else
  # shellcheck source=../lib.sh
  source "$VM_DIR/lib.sh"
  compose up -d --no-build
fi
printf '%s %s %s rollback\n' "$(date -u +%FT%TZ)" "$released" "$previous" >> "$HISTORY"
echo "now running $previous"
