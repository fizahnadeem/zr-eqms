#!/usr/bin/env bash
# Nightly backup: the eqms database (pg_dump, custom format, owners and grants kept) and the uploaded evidence
# files, encrypted (AES-256, PBKDF2 600,000 iterations), on the VM disk, kept BACKUP_RETENTION_DAYS (3).
#
#   bash backup.sh             take a backup now (eqms-backup.timer runs this nightly)
#   bash backup.sh --purge-all delete every backup first, then take a fresh one: for "delete now" requests,
#                              after a university or a person was erased (EVD-3)
source "$(dirname "$0")/common.sh"
need_key
mkdir -p "$DEST"
if [[ "${1:-}" == "--purge-all" ]]; then
  find "$DEST" -maxdepth 1 -name "$PREFIX-*" -type f -delete
  echo "purged all backups in $DEST"
  if [[ -n "$GCS_BUCKET" ]]; then
    gcloud storage rm --quiet "$GCS_PREFIX/$PREFIX-*" 2>/dev/null || true
    echo "purged all backups in $GCS_PREFIX"
  fi
fi

stamp=$(date -u +%Y%m%dT%H%M%SZ)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

pg pg_dump -U "$PG_USER" -Fc "$DB" > "$work/db.dump"
# Streamed through stdout, not a bind mount: works the same on the VM and on a PC.
docker run --rm -v "$FILES_VOLUME:/data:ro" alpine:3.21 tar -C /data -czf - . > "$work/files.tar.gz"
tar -C "$work" -cf - db.dump files.tar.gz | encrypt "$DEST/$PREFIX-$stamp.tar.enc"
( cd "$DEST" && sha256sum "$PREFIX-$stamp.tar.enc" > "$PREFIX-$stamp.sha256" )

# Short retention: erased data leaves the backups within RETENTION_DAYS days (rule 3.2.6, EVD-3).
find "$DEST" -maxdepth 1 -name "$PREFIX-*" -type f -mtime "+$((RETENTION_DAYS - 1))" -delete
date -u +%s > "$DEST/.last-success"
echo "backup ok: $PREFIX-$stamp.tar.enc ($(du -h "$DEST/$PREFIX-$stamp.tar.enc" | cut -f1)); kept: $(ls "$DEST"/*.tar.enc | wc -l)"

# Off the VM: the same encrypted file and its checksum. The bucket's lifecycle rule deletes objects after
# BACKUP_RETENTION_DAYS (docs/RECOVERY_PLAN.md), so erased data leaves this copy on the same schedule.
if [[ -n "$GCS_BUCKET" ]]; then
  if gcloud storage cp --quiet "$DEST/$PREFIX-$stamp.tar.enc" "$DEST/$PREFIX-$stamp.sha256" "$GCS_PREFIX/" >/dev/null 2>&1; then
    date -u +%s > "$DEST/.last-offsite"
    echo "off-VM copy ok: $GCS_PREFIX/$PREFIX-$stamp.tar.enc"
  else
    echo "off-VM copy FAILED to $GCS_PREFIX (the VM's service account needs Storage Object Admin on the bucket)" >&2
    exit 1
  fi
fi
