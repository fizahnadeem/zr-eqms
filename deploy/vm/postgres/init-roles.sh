#!/bin/sh
# Runs once, as the postgres superuser, when the database volume is first created.
# eqms_owner owns the schema and runs migrations. eqms_app (api), eqms_auth (api sign-in) and eqms_worker
# (worker) own nothing, so row-level security always applies to them (architecture 2.7).
set -eu

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v dbname="$POSTGRES_DB" \
  -v owner_pw="$EQMS_OWNER_PASSWORD" \
  -v app_pw="$EQMS_APP_PASSWORD" \
  -v worker_pw="$EQMS_WORKER_PASSWORD" \
  -v auth_pw="$EQMS_AUTH_PASSWORD" <<'SQL'
CREATE ROLE eqms_owner LOGIN PASSWORD :'owner_pw';
CREATE ROLE eqms_app LOGIN PASSWORD :'app_pw' NOBYPASSRLS;
CREATE ROLE eqms_worker LOGIN PASSWORD :'worker_pw' NOBYPASSRLS;
CREATE ROLE eqms_auth LOGIN PASSWORD :'auth_pw' NOBYPASSRLS;

REVOKE ALL ON DATABASE :"dbname" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"dbname" TO eqms_owner, eqms_app, eqms_worker, eqms_auth;
ALTER SCHEMA public OWNER TO eqms_owner;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;

-- Extensions need the superuser; migrations only check they exist.
CREATE EXTENSION IF NOT EXISTS vector;
SQL
