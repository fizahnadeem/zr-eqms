#!/bin/sh
# Runs the api and worker test suites, including the database tests (tenant isolation, audit log, queue),
# against a throwaway eqms_test database in the running stack. Never touches the eqms database.
# Usage (from deploy/vm, stack running): sh scripts/test-backend.sh
set -eu
cd "$(dirname "$0")/.."
set -a; . ./.env; set +a

# Dex (deploy/test/sso) is test-only: fail before anything else if a VM Compose file or the release names it.
bash scripts/check-test-services.sh

TEST_DB=eqms_test
NETWORK=eqms_data

echo "== preparing $TEST_DB"
docker compose exec -T db psql -v ON_ERROR_STOP=1 -U postgres -d postgres -q \
  -c "DROP DATABASE IF EXISTS $TEST_DB WITH (FORCE)" \
  -c "CREATE DATABASE $TEST_DB OWNER eqms_owner" \
  -c "REVOKE ALL ON DATABASE $TEST_DB FROM PUBLIC" \
  -c "GRANT CONNECT ON DATABASE $TEST_DB TO eqms_owner, eqms_app, eqms_worker, eqms_auth"
docker compose exec -T db psql -v ON_ERROR_STOP=1 -U postgres -d "$TEST_DB" -q \
  -c "ALTER SCHEMA public OWNER TO eqms_owner" \
  -c "REVOKE CREATE ON SCHEMA public FROM PUBLIC" \
  -c "CREATE EXTENSION IF NOT EXISTS vector"

OWNER="eqms_owner:${EQMS_OWNER_PASSWORD}@db:5432/$TEST_DB"
APP="eqms_app:${EQMS_APP_PASSWORD}@db:5432/$TEST_DB"
AUTH="eqms_auth:${EQMS_AUTH_PASSWORD}@db:5432/$TEST_DB"
WORKER="eqms_worker:${EQMS_WORKER_PASSWORD}@db:5432/$TEST_DB"

echo "== migrating $TEST_DB"
docker run --rm --network "$NETWORK" -e DATABASE_URL="postgresql+psycopg://$OWNER" -e PROXY_SECRET="$PROXY_SECRET" \
  "eqms-api:${EQMS_VERSION:-local}" alembic upgrade head

echo "== api: lint, types, tests"
docker run --rm --network "$NETWORK" \
  -e TEST_OWNER_DATABASE_URL="postgresql+psycopg://$OWNER" -e TEST_APP_DATABASE_URL="postgresql+psycopg://$APP" \
  -e TEST_AUTH_DATABASE_URL="postgresql+psycopg://$AUTH" \
  eqms-api-dev

echo "== worker: lint, types, tests"
docker run --rm --network "$NETWORK" \
  -e TEST_OWNER_DATABASE_URL="postgresql://$OWNER" -e TEST_WORKER_DATABASE_URL="postgresql://$WORKER" \
  -e DATABASE_URL="postgresql://unused" \
  eqms-worker-dev

docker compose exec -T db psql -U postgres -d postgres -q -c "DROP DATABASE IF EXISTS $TEST_DB WITH (FORCE)"
echo "== all backend checks passed"
