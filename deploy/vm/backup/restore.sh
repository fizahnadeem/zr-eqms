#!/usr/bin/env bash
# Restore the stack from one backup file. STOPS web, api and worker, REPLACES the database and the evidence
# files, then starts everything again. Everything after the backup's time is lost.
#
#   bash restore.sh /srv/zr/backups/eqms/eqms-<stamp>.tar.enc [--yes]
source "$(dirname "$0")/common.sh"
FILE="${1:?usage: restore.sh <backup .tar.enc> [--yes]}"
need_key
( cd "$(dirname "$FILE")" && sha256sum -c "$(basename "${FILE%.tar.enc}").sha256" )
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
decrypt "$FILE" | tar -C "$work" -xf -

if [[ "${2:-}" != "--yes" ]]; then
  read -rp "This replaces the live '$DB' database and evidence files. Type RESTORE to continue: " answer
  [[ "$answer" == "RESTORE" ]] || { echo "cancelled"; exit 1; }
fi

compose stop web api worker
# A fresh database, set up as postgres/init-roles.sh does; the roles themselves live in the cluster.
psql_q -d postgres -c "DROP DATABASE IF EXISTS $DB WITH (FORCE)" -c "CREATE DATABASE $DB OWNER eqms_owner" \
  -c "REVOKE ALL ON DATABASE $DB FROM PUBLIC" \
  -c "GRANT CONNECT ON DATABASE $DB TO eqms_owner, eqms_app, eqms_worker, eqms_auth" >/dev/null
psql_q -d "$DB" -c "ALTER SCHEMA public OWNER TO eqms_owner" -c "REVOKE CREATE ON SCHEMA public FROM PUBLIC" >/dev/null
pg pg_restore -U "$PG_USER" -d "$DB" --exit-on-error < "$work/db.dump"
docker run --rm -i -v "$FILES_VOLUME:/data" alpine:3.21 \
  sh -c 'find /data -mindepth 1 -delete && tar -C /data -xzf -' < "$work/files.tar.gz"
compose up -d --no-build
echo "restored from $(basename "$FILE")"
