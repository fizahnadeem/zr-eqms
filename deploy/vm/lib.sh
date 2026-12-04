# shellcheck shell=bash disable=SC2034  # sourced: SERVICES, PG_USER and FILES_VOLUME are used by the scripts
# Shared by the operations scripts (sourced). Knows the two ways this stack runs:
#   standalone  this folder's docker-compose.yml: its own Caddy and Postgres (a laptop, or a VM of its own)
#   platform    platform/compose.yaml: only web, api and worker, behind the shared zr-platform Caddy and
#               Postgres that other zircomium agents on the VM also use (architecture 2.10)
# Choose with EQMS_MODE in .env (or the environment). Reads single values from .env without sourcing it, so a
# value with spaces or angle brackets (MAIL_FROM) cannot break a script.

VM_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# Git Bash on Windows (local runs) must not rewrite container paths such as /data.
export MSYS_NO_PATHCONV=1

# Native path for Windows programs (openssl, curl) under Git Bash; unchanged on Linux.
native() { if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else printf '%s' "$1"; fi; }

env_get() {  # env_get NAME [default]: the environment wins, then .env, then the default
  local value="${!1:-}"
  if [[ -z "$value" && -f "$VM_DIR/.env" ]]; then
    value=$(sed -n "s/^$1=//p" "$VM_DIR/.env" | tail -n1 | tr -d '\r')
    value="${value#\"}"; value="${value%\"}"
  fi
  printf '%s' "${value:-${2:-}}"
}

EQMS_MODE="$(env_get EQMS_MODE standalone)"
case "$EQMS_MODE" in
  standalone)
    COMPOSE_ARGS=()
    SERVICES=(caddy web api worker db)
    PG_USER="${EQMS_PG_USER:-postgres}"
    pg() { docker compose exec -T db "$@"; }
    ;;
  platform)
    COMPOSE_ARGS=(-f platform/compose.yaml --env-file .env)  # relative: compose() runs from deploy/vm
    SERVICES=(web api worker)
    PG_USER="${EQMS_PG_USER:-zr_admin}"
    pg() { docker exec -i "${ZR_PG_CONTAINER:-zr-platform-postgres-1}" "$@"; }
    ;;
  *) echo "EQMS_MODE must be standalone or platform" >&2; exit 2 ;;
esac
compose() { (cd "$VM_DIR" && docker compose "${COMPOSE_ARGS[@]}" "$@"); }
# The uploaded-files volume, named after the Compose project (eqms unless COMPOSE_PROJECT_NAME says otherwise).
FILES_VOLUME="${EQMS_FILES_VOLUME:-${COMPOSE_PROJECT_NAME:-eqms}_evidence-files}"
# Child processes (the browser checks in frontend/scripts) call docker compose and psql themselves.
export EQMS_MODE
if [[ "$EQMS_MODE" == platform ]]; then
  export ZR_PG_CONTAINER="${ZR_PG_CONTAINER:-zr-platform-postgres-1}"
  COMPOSE_FILE="$(native "$VM_DIR/platform/compose.yaml")"
  COMPOSE_ENV_FILES="$(native "$VM_DIR/.env")"
  export COMPOSE_FILE COMPOSE_ENV_FILES
fi
# psql in the database container as its superuser: no password crosses the network.
psql_q() { pg psql -U "$PG_USER" -v ON_ERROR_STOP=1 -tA "$@"; }
