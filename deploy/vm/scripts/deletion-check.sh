#!/usr/bin/env bash
# Proves "Delete my data" end to end (EVD-3, rule 3.4, demo acceptance "full deletion proven"):
#   1. a throwaway synthetic user signs in and uploads a sample document; the worker extracts text and vectors
#   2. a backup is taken: it holds the document and the user
#   3. the user deletes their data through the public URL; the session ends
#   4. database rows, text chunks, vectors, the stored file and the user's name are gone; the erasure is recorded
#      and a confirmation email was sent
#   5. backups: the old backup still holds the data until it ages out; a backup older than the retention is
#      deleted by the next run, and a fresh backup no longer holds anything of the user
# Uses its own temporary backup folder, never the real backups. Needs NOTIFIER=outbox (it reads the sign-in link
# from the outbox), so run it locally, or on the VM before email is switched to SMTP. Prints counts, never text.
#
#   bash scripts/deletion-check.sh           (from deploy/vm; locally add CURL_OPTS=-k)
set -euo pipefail
# shellcheck source=../lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/../lib.sh"
cd "$VM_DIR"
NOTIFIER="$(env_get NOTIFIER outbox)"
PUBLIC_URL="$(env_get PUBLIC_URL)"
BACKUP_RETENTION_DAYS="$(env_get BACKUP_RETENTION_DAYS 3)"
[[ "$NOTIFIER" == outbox ]] || { echo "needs NOTIFIER=outbox (reads the sign-in link from the outbox)"; exit 2; }
BASE="${PUBLIC_URL%/}"
CURL_OPTS="${CURL_OPTS:-}"
SAMPLE="$VM_DIR/../../samples/evidence/en-policy.pdf"
stamp=$(date -u +%Y%m%d%H%M%S)
EMAIL="deletion.check.$stamp@example.edu"
NAME="Deletion Check $stamp"
TITLE="Deletion check document $stamp"
work=$(mktemp -d)
jar="$work/cookies"
export BACKUP_DIR="$work/backups"
mkdir -p "$BACKUP_DIR"
trap 'rm -rf "$work"' EXIT
jar=$(native "$jar")
ok() { echo "ok - $*"; }
die() { echo "FAILED: $*" >&2; exit 1; }
# shellcheck disable=SC2086
api() { curl -s $CURL_OPTS -b "$jar" -c "$jar" -m 30 "$@"; }
sql() { psql_q -d eqms -c "$1"; }
field() { sed -n "s/.*\"$1\":\"\\([^\"]*\\)\".*/\\1/p" | head -n1; }
in_backup() {  # how many times a value appears in the newest backup (database dump as SQL, plus file names)
  local file; file=$(ls -t "$BACKUP_DIR"/eqms-*.tar.enc | head -n1); mkdir -p "$work/x"
  bash -c "source backup/common.sh; decrypt '$file'" | tar -C "$work/x" -xf -
  { pg pg_restore -f - < "$work/x/db.dump"; tar -tzf "$work/x/files.tar.gz"; } | grep -c -- "$1" || true
}

# 1. A throwaway user, signed in through the real link.
compose run --rm --no-deps migrate python -m app.cli add-user "$EMAIL" "$NAME" faculty >/dev/null
api -X POST -H 'content-type: application/json' -d "{\"email\":\"$EMAIL\"}" "$BASE/api/v1/auth/link" >/dev/null
sleep 1
token=$(compose exec -T api tail -n 20 /data/outbox/outbox.jsonl | grep "$EMAIL" | tail -n1 | sed -n 's/.*#token=\([A-Za-z0-9_-]*\).*/\1/p')
[[ -n "$token" ]] || die "no sign-in link in the outbox"
csrf=$(api -X POST -H 'content-type: application/json' -d "{\"token\":\"$token\"}" "$BASE/api/v1/auth/verify" | field csrfToken)
[[ -n "$csrf" ]] || die "sign-in failed"
ok "throwaway user signed in"

code=$(api -X POST -H "x-csrf-token: $csrf" -F "file=@$(native "$SAMPLE")" -F "title=$TITLE" -F type=policy \
  -F "program=BS Computer Science" -F "owner=QA Office" "$BASE/api/v1/evidence" | field id)
[[ -n "$code" ]] || die "upload failed"
for _ in $(seq 1 80); do
  body=$(api "$BASE/api/v1/evidence/$code")
  [[ "$body" == *'"processing":"ready"'* && "$body" == *'"status":"done"'* ]] && break
  sleep 1.5
done
[[ "$body" == *'"processing":"ready"'* ]] || die "document not processed"
user_id=$(sql "SELECT id FROM users WHERE email = '$EMAIL'")
version="SELECT v.id FROM document_versions v JOIN documents d ON d.id = v.document_id WHERE d.created_by = '$user_id'"
key=$(sql "SELECT v.storage_key FROM document_versions v JOIN documents d ON d.id = v.document_id WHERE d.created_by = '$user_id'")
chunks=$(sql "SELECT count(*) FROM chunks WHERE version_id IN ($version)")
vectors=$(sql "SELECT count(*) FROM chunks WHERE version_id IN ($version) AND embedding IS NOT NULL")
(( chunks > 0 && vectors > 0 )) || die "no text or vectors stored"
docker run --rm -v "$FILES_VOLUME:/data:ro" alpine:3.21 test -f "/data/$key" || die "file not stored"
ok "$code uploaded: file stored, $chunks text chunks, $vectors vectors"

# 2. A backup that holds it.
bash backup/backup.sh >/dev/null
before_email=$(in_backup "$EMAIL"); before_title=$(in_backup "$TITLE"); before_key=$(in_backup "${key#*/}")
(( before_email > 0 && before_title > 0 && before_key > 0 )) || die "the backup does not hold the user's data"
ok "backup taken: holds the user, the document and its file"
old=$(ls -t "$BACKUP_DIR"/eqms-*.tar.enc | head -n1)

# 3. Delete my data.
result=$(api -X POST -H "x-csrf-token: $csrf" -w ' %{http_code}' "$BASE/api/v1/me/deletion")
[[ "$result" == *' 200' ]] || die "deletion answered ${result##* }"
clear_by=$(field backupsClearBy <<< "$result")
[[ "$(api -w ' %{http_code}' "$BASE/api/v1/auth/me")" == *' 401' ]] || die "session still valid"
ok "deletion carried out; session ended; backups clear by ${clear_by:0:10}"

# 4. Gone everywhere in the live system.
[[ "$(sql "SELECT count(*) FROM users WHERE email = '$EMAIL' OR name = '$NAME'")" == 0 ]] || die "user row left"
[[ "$(sql "SELECT count(*) FROM documents WHERE title = '$TITLE'")" == 0 ]] || die "document left"
[[ "$(sql "SELECT count(*) FROM chunks c JOIN document_versions v ON v.id = c.version_id WHERE v.storage_key = '$key'")" == 0 ]] || die "text left"
[[ "$(sql "SELECT count(*) FROM audit_log WHERE actor_label = '$NAME' OR details::text LIKE '%$EMAIL%'")" == 0 ]] || die "name left in the audit log"
[[ "$(sql "SELECT count(*) FROM audit_log WHERE actor_id = '$user_id' AND actor_label <> 'Deleted user'")" == 0 ]] || die "audit not relabelled"
[[ "$(sql "SELECT count(*) FROM deletion_requests WHERE user_id = '$user_id' AND documents_deleted = 1 AND files_deleted = 1")" == 1 ]] || die "erasure not recorded"
! docker run --rm -v "$FILES_VOLUME:/data:ro" alpine:3.21 test -e "/data/$key" || die "file left on disk"
compose exec -T api grep -q "\"kind\": \"deletion_confirmed\".*$EMAIL\|$EMAIL.*\"kind\": \"deletion_confirmed\"" /data/outbox/outbox.jsonl \
  || die "no confirmation email"
ok "live system: user, document, text, vectors and file gone; name replaced in the audit log; erasure recorded; confirmation emailed"

# 5. Backups: the old one ages out, a fresh one holds nothing of the user.
touch -d "@$(( $(date +%s) - ($BACKUP_RETENTION_DAYS * 86400) - 3600 ))" "$old" "${old%.tar.enc}.sha256"
bash backup/backup.sh >/dev/null
[[ ! -e "$old" ]] || die "an expired backup was kept"
after_email=$(in_backup "$EMAIL"); after_title=$(in_backup "$TITLE"); after_key=$(in_backup "${key#*/}")
(( after_email == 0 && after_title == 0 && after_key == 0 )) || die "the fresh backup still holds the user's data"
ok "backups: one older than $BACKUP_RETENTION_DAYS days is deleted by the next run; the fresh one holds nothing of the user"
echo "deletion check passed"
