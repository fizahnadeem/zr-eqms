#!/usr/bin/env bash
# Create (or update the passwords of) the eqms database and its four roles on the shared zr-platform Postgres,
# as deploy/vm/postgres/init-roles.sh does for the standalone stack. Run once, from deploy/vm, before the first
# start in platform mode, and again after changing an EQMS_*_PASSWORD in .env.
#
#   bash platform/add-eqms-db.sh
#
# Passwords are read from deploy/vm/.env and reach psql on stdin only: never in argv, the process list or
# shell history. eqms_owner owns the schema; eqms_app, eqms_auth and eqms_worker own nothing (row-level security).
# The shared Postgres must run with log_error_verbosity=terse (no DETAIL lines with row values in its log), like the
# standalone one; that is a platform setting, see OPERATIONS.md section 1, step 3.
set -euo pipefail
# shellcheck source=../lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/../lib.sh"
[[ "$EQMS_MODE" == platform ]] || { echo "set EQMS_MODE=platform in deploy/vm/.env first" >&2; exit 2; }
for name in EQMS_OWNER_PASSWORD EQMS_APP_PASSWORD EQMS_WORKER_PASSWORD EQMS_AUTH_PASSWORD; do
  value="$(env_get "$name")"
  [[ "$value" =~ ^[A-Za-z0-9._~-]{24,}$ ]] || { echo "$name: use 24+ characters: letters, digits, . _ ~ -" >&2; exit 2; }
done

{
  printf "\\set owner_pw '%s'\n" "$(env_get EQMS_OWNER_PASSWORD)"
  printf "\\set app_pw '%s'\n" "$(env_get EQMS_APP_PASSWORD)"
  printf "\\set worker_pw '%s'\n" "$(env_get EQMS_WORKER_PASSWORD)"
  printf "\\set auth_pw '%s'\n" "$(env_get EQMS_AUTH_PASSWORD)"
  cat <<'SQL'
SELECT 'CREATE ROLE eqms_owner LOGIN' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'eqms_owner') \gexec
SELECT 'CREATE ROLE eqms_app LOGIN NOBYPASSRLS' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'eqms_app') \gexec
SELECT 'CREATE ROLE eqms_worker LOGIN NOBYPASSRLS' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'eqms_worker') \gexec
SELECT 'CREATE ROLE eqms_auth LOGIN NOBYPASSRLS' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'eqms_auth') \gexec
SELECT format('ALTER ROLE eqms_owner PASSWORD %L', :'owner_pw') \gexec
SELECT format('ALTER ROLE eqms_app PASSWORD %L', :'app_pw') \gexec
SELECT format('ALTER ROLE eqms_worker PASSWORD %L', :'worker_pw') \gexec
SELECT format('ALTER ROLE eqms_auth PASSWORD %L', :'auth_pw') \gexec
SELECT 'CREATE DATABASE eqms OWNER eqms_owner' WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'eqms') \gexec
REVOKE ALL ON DATABASE eqms FROM PUBLIC;
GRANT CONNECT ON DATABASE eqms TO eqms_owner, eqms_app, eqms_worker, eqms_auth;
\connect eqms
ALTER SCHEMA public OWNER TO eqms_owner;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
CREATE EXTENSION IF NOT EXISTS vector;
SQL
} | pg psql -q -v ON_ERROR_STOP=1 -U "$PG_USER" -d postgres
echo "eqms database and roles ready on the shared Postgres. Check that it runs with log_error_verbosity=terse (OPERATIONS.md section 1)."
echo "Next: docker compose -f platform/compose.yaml --env-file .env up -d --no-build"
