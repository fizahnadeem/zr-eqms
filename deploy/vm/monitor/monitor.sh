#!/usr/bin/env bash
# Health and resource probe (architecture 2.9: health probe every 5 minutes, uptime and resource alerts).
# Run by eqms-monitor.timer. One line per run in the journal; an email to ALERT_EMAIL (through the app's own
# SMTP settings) only when the set of failing checks changes, so a long outage sends one alert and one recovery.
# It reads counts and states only, never document text or personal data (rule 3.2.4).
#
#   bash monitor.sh          run the checks (exit 1 if any fails)
#   bash monitor.sh --test   also send a test alert, to prove alerts reach ALERT_EMAIL
set -euo pipefail
umask 077
# shellcheck source=../lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/../lib.sh"
PUBLIC_URL="$(env_get PUBLIC_URL)"

ROOT="${ZR_ROOT:-/srv/zr}"
STATE="${MONITOR_STATE:-$ROOT/monitor/eqms.state}"
BACKUP_DIR="${BACKUP_DIR:-$ROOT/backups/eqms}"
DISK_PATH="${MONITOR_DISK_PATH:-/}"
DISK_MAX="${MONITOR_DISK_MAX_PERCENT:-85}"
MEM_MIN="${MONITOR_MEM_MIN_PERCENT:-10}"
BACKUP_MAX_HOURS="${MONITOR_BACKUP_MAX_HOURS:-26}"
QUEUE_MAX_MINUTES="${MONITOR_QUEUE_MAX_MINUTES:-15}"
FAILED_JOBS_MAX="${MONITOR_FAILED_JOBS_PER_HOUR:-5}"
# Locally the certificate comes from Caddy's internal CA: MONITOR_CURL_OPTS=-k. Never on the VM.
CURL_OPTS="${MONITOR_CURL_OPTS:-}"
mkdir -p "$(dirname "$STATE")"

failures=()
fail() { failures+=("$1"); }

# 1. The public health endpoint, end to end: Caddy, web, api, database.
# shellcheck disable=SC2086
health=$(curl -s $CURL_OPTS -m 15 -w ' %{http_code}' "${PUBLIC_URL%/}/api/health" || echo " 000")
[[ "$health" == *'"database":"ok"'*' 200' ]] || fail "health: HTTP ${health##* }"

# 2. Containers: running, healthy where a health check exists, no out-of-memory kill, no new restarts.
declare -A previous_restarts=()
if [[ -f "$STATE.restarts" ]]; then
  while read -r name count; do previous_restarts[$name]=$count; done < "$STATE.restarts"
fi
: > "$STATE.restarts.new"
for service in "${SERVICES[@]}"; do
  id=$(compose ps -q "$service" 2>/dev/null || true)
  if [[ -z "$id" ]]; then fail "$service: not running"; continue; fi
  read -r status health_state oom restarts < <(docker inspect -f \
    '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}} {{.State.OOMKilled}} {{.RestartCount}}' "$id")
  echo "$service $restarts" >> "$STATE.restarts.new"
  [[ "$status" == running ]] || fail "$service: $status"
  [[ "$health_state" == healthy || "$health_state" == none ]] || fail "$service: $health_state"
  [[ "$oom" == false ]] || fail "$service: killed for lack of memory (OOM)"
  (( restarts <= ${previous_restarts[$service]:-$restarts} )) || fail "$service: restarted ($restarts restarts)"
done
mv "$STATE.restarts.new" "$STATE.restarts"

# 3. Disk and memory of the VM.
disk=$(df -P "$DISK_PATH" | awk 'NR == 2 { sub("%", "", $5); print $5 }')
(( disk <= DISK_MAX )) || fail "disk: ${disk}% used"
# MemAvailable counts reclaimable cache as free (Linux; absent on a Windows laptop, where this is skipped).
if grep -q '^MemAvailable:' /proc/meminfo 2>/dev/null; then
  available=$(awk '/^MemAvailable:/ { a = $2 } /^MemTotal:/ { t = $2 } END { print int(a * 100 / t) }' /proc/meminfo)
  (( available >= MEM_MIN )) || fail "memory: ${available}% available"
fi

# 4. Backups: the last successful one is recent (skipped where no backups are set up, as on a laptop).
if [[ -d "$BACKUP_DIR" ]]; then
  last=$(cat "$BACKUP_DIR/.last-success" 2>/dev/null || echo 0)
  age=$(( ($(date -u +%s) - last) / 3600 ))
  (( age <= BACKUP_MAX_HOURS )) || fail "backup: last success ${age} h ago"
  # The copy off the VM, when one is configured (docs/RECOVERY_PLAN.md).
  if [[ -n "$(env_get BACKUP_GCS_BUCKET "")" ]]; then
    last=$(cat "$BACKUP_DIR/.last-offsite" 2>/dev/null || echo 0)
    age=$(( ($(date -u +%s) - last) / 3600 ))
    (( age <= BACKUP_MAX_HOURS )) || fail "backup: last off-VM copy ${age} h ago"
  fi
fi

# 5. The job queue: nothing waiting too long, few failures (counts only).
queue=$(psql_q -d eqms -F ' ' -c \
  "SELECT count(*) FILTER (WHERE status = 'queued' AND run_after < now() - interval '$QUEUE_MAX_MINUTES minutes'),
          count(*) FILTER (WHERE status = 'failed' AND finished_at > now() - interval '1 hour') FROM jobs" 2>/dev/null || echo "? ?")
read -r stuck failed <<< "$queue"
if [[ "$stuck" == "?" ]]; then fail "queue: database not reachable"
else
  (( stuck == 0 )) || fail "queue: $stuck jobs waiting over $QUEUE_MAX_MINUTES min"
  (( failed <= FAILED_JOBS_MAX )) || fail "queue: $failed jobs failed in the last hour"
fi

# Report, and alert only on change.
summary=$(printf '%s\n' "${failures[@]+"${failures[@]}"}" | sed '/^$/d' | sort)
before=$(cat "$STATE" 2>/dev/null || true)
printf '%s' "$summary" > "$STATE"
alert() {
  compose exec -T api python -m app.cli send-alert "$1" <<< "$2" >/dev/null 2>&1 \
    || echo "alert could not be sent (api down?): $1" >&2
}
host=$(hostname)
if [[ -n "$summary" ]]; then
  echo "monitor FAIL: $(paste -sd ';' <<< "$summary")"
  [[ "$summary" == "$before" ]] || alert "$host: $(wc -l <<< "$summary") check(s) failing" "$summary"
else
  echo "monitor ok: health 200, ${#SERVICES[@]} containers fine, disk ${disk}%"
  [[ -z "$before" ]] || alert "$host: recovered" "All checks pass again. Previously failing:"$'\n'"$before"
fi
if [[ "${1:-}" == "--test" ]]; then alert "$host: test alert" "Test from monitor.sh --test. Alerts reach this address."; fi
[[ -z "$summary" ]]
