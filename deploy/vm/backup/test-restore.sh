#!/usr/bin/env bash
# Prove the newest backup restores, without touching the live stack: restore the database into a scratch
# database, compare row counts with live, check that row-level security came back and that every stored file
# the database refers to is in the backup, then drop the scratch database. Weekly (eqms-restore-test.timer).
#
#   bash test-restore.sh
source "$(dirname "$0")/common.sh"
SCRATCH="${DB}_restore_test"
need_key
latest=$(newest)
[[ -n "$latest" ]] || { echo "FAILED: no backup in $DEST"; exit 1; }
( cd "$DEST" && sha256sum -c "$(basename "${latest%.tar.enc}").sha256" >/dev/null )
work=$(mktemp -d)
trap 'rm -rf "$work"; psql_q -d postgres -c "DROP DATABASE IF EXISTS $SCRATCH WITH (FORCE)" >/dev/null 2>&1 || true' EXIT
decrypt "$latest" | tar -C "$work" -xf -

psql_q -d postgres -c "DROP DATABASE IF EXISTS $SCRATCH WITH (FORCE)" -c "CREATE DATABASE $SCRATCH OWNER eqms_owner" >/dev/null
psql_q -d "$SCRATCH" -c "ALTER SCHEMA public OWNER TO eqms_owner" >/dev/null
pg pg_restore -U "$PG_USER" -d "$SCRATCH" --exit-on-error < "$work/db.dump"

fail=0
for table in universities users documents document_versions chunks verdicts criterion_reviews audit_log; do
  restored=$(psql_q -d "$SCRATCH" -c "SELECT count(*) FROM $table")
  live=$(psql_q -d "$DB" -c "SELECT count(*) FROM $table")
  echo "  $table: backup $restored, live $live"
done
policies=$(psql_q -d "$SCRATCH" -c "SELECT count(*) FROM pg_policies WHERE schemaname = 'public'")
echo "  row-level security policies restored: $policies"
(( policies > 0 )) || fail=1
# Every file key in the restored database must be in the files archive (the reverse may differ: files are
# written before their row commits).
psql_q -d "$SCRATCH" -c "SELECT storage_key FROM document_versions ORDER BY 1" | sed '/^$/d' > "$work/keys"
tar -tzf "$work/files.tar.gz" | sed -n 's#^\./##p' | grep -v '/$' | sort > "$work/files"
missing=$(comm -23 "$work/keys" "$work/files" | wc -l)
echo "  files in backup: $(wc -l < "$work/files"); referenced but missing: $missing"
(( missing == 0 )) || fail=1
# Every encrypted secret (O-7, AUTH-3) must decrypt with the key in .env: a backup restores fully only with the
# key that was in use when it was taken (OPERATIONS.md, Encryption key). Prints counts only.
if secrets=$(compose run --rm --no-deps -T migrate python -m app.cli check-secrets --database "$SCRATCH" 2>&1); then
  echo "  encrypted secrets: $(printf '%s' "$secrets" | tail -n1)"
else
  echo "  encrypted secrets: FAILED, $(printf '%s' "$secrets" | tail -n1)"
  fail=1
fi
[[ $fail -eq 0 ]] && echo "PASS: $(basename "$latest") restores cleanly" || { echo "FAILED: $(basename "$latest")"; exit 1; }
