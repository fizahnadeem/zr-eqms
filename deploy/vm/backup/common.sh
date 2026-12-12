# shellcheck shell=bash disable=SC2034  # sourced: the variables are used by the scripts that source it
# Shared settings for the backup scripts (sourced, not run). Pattern from the recruitment-screening agent
# (its deploy/vm/BACKUPS.md), adapted to this stack: the eqms database (in this stack's Postgres, or the shared
# platform's, see ../lib.sh) and the evidence-files volume. Overrides: ../OPERATIONS.md, Backups.
set -euo pipefail
umask 077
# shellcheck source=../lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/../lib.sh"

ROOT="${ZR_ROOT:-/srv/zr}"
DEST="${BACKUP_DIR:-$ROOT/backups/eqms}"
KEY="${BACKUP_PASSWORD_FILE:-$ROOT/backups/.backup-password}"
# Rule 3.2.6 and EVD-3: 3 days by default, never more than the 7-day deletion promise.
RETENTION_DAYS="$(env_get BACKUP_RETENTION_DAYS 3)"
# Optional copy off the VM (recovery plan: losing the VM). Empty: backups stay on the VM disk only.
GCS_BUCKET="$(env_get BACKUP_GCS_BUCKET "")"
GCS_PREFIX="gs://${GCS_BUCKET}/eqms"
DB="${EQMS_DB:-eqms}"
PREFIX="eqms"

(( RETENTION_DAYS >= 1 && RETENTION_DAYS <= 7 )) || { echo "BACKUP_RETENTION_DAYS must be 1 to 7" >&2; exit 2; }

encrypt() { openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -salt -pass "file:$(native "$KEY")" -out "$(native "$1")"; }
decrypt() { openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass "file:$(native "$KEY")" -in "$(native "$1")"; }
need_key() { [[ -s "$KEY" ]] || { echo "missing $KEY (see deploy/vm/OPERATIONS.md, Backups)" >&2; exit 1; }; }
newest() { find "$DEST" -maxdepth 1 -name "$PREFIX-*.tar.enc" -printf '%T@ %p\n' 2>/dev/null | sort -rn | head -n1 | cut -d' ' -f2-; }
