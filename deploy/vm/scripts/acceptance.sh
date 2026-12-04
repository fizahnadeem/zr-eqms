#!/usr/bin/env bash
# Demo acceptance (4-phases.md, phase 6 exit test), one item per section. Run from deploy/vm on the machine
# that runs the stack (the VM, or a workstation locally with CURL_OPTS=-k).
#
#   bash scripts/acceptance.sh                 every check that is safe on a live stack
#   bash scripts/acceptance.sh --with-restore  also a real restore.sh round trip (stops the app for a minute)
#
# Browser checks (frontend/scripts/stack-*.mjs) run too when Node and the frontend's packages are present: on a
# workstation. On the VM, do the two browser steps by hand (OPERATIONS.md, Acceptance).
set -uo pipefail
# shellcheck source=../lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/../lib.sh"
cd "$VM_DIR" || exit 1
PUBLIC_URL="$(env_get PUBLIC_URL)"
NOTIFIER="$(env_get NOTIFIER outbox)"
LLM_PROVIDER="$(env_get LLM_PROVIDER demo)"
HTTP_PORT="$(env_get HTTP_PORT 80)"
CURL_OPTS="${CURL_OPTS:-}"
export CURL_OPTS
FRONTEND="$VM_DIR/../../frontend"
url="${PUBLIC_URL%/}"
hostport="${url#https://}"
host="${hostport%%:*}"
port="${hostport#"$host"}"; port="${port#:}"; port="${port:-443}"
http_port="$HTTP_PORT"
results=()
record() { local evidence="${3//$'\n'/; }"; results+=("$1|$2|$evidence"); printf '%-4s %s: %s\n' "$2" "$1" "$evidence"; }
browser() { command -v node >/dev/null 2>&1 && [[ -d "$FRONTEND/node_modules/@playwright" ]]; }
run_node() { (cd "$FRONTEND" && STACK_URL="$url" node "scripts/$1" 2>&1 | grep -v -e 'Container eqms' -e '^[[:space:]]*$' | tail -n 1); }

echo "== 1. HTTPS works and unknown hosts are refused"
# shellcheck disable=SC2086
code=$(curl -s $CURL_OPTS -o /dev/null -w '%{http_code}' -m 15 "$url/api/health")
# shellcheck disable=SC2086
unknown_http=$(curl -s -o /dev/null -w '%{http_code}' -m 10 -H 'Host: unknown.example' "http://127.0.0.1:$http_port/" || true)
# shellcheck disable=SC2086
unknown_tls=$(curl -s $CURL_OPTS -o /dev/null -w '%{http_code}' -m 10 --resolve "unknown.example:$port:127.0.0.1" "https://unknown.example:$port/" || true)
# Refused: the connection is dropped (this stack's Caddy) or an empty 404 (the shared platform's Caddy).
if [[ "$code" == 200 && "$unknown_http" =~ ^(000|404)$ && "$unknown_tls" == 000 ]]; then
  record "HTTPS and unknown hosts" PASS "health 200 over HTTPS; unknown host refused over HTTP and HTTPS"
else
  record "HTTPS and unknown hosts" FAIL "health $code, unknown HTTP $unknown_http, unknown HTTPS $unknown_tls"
fi

echo "== 2. Synthetic documents are evaluated with verified quotes"
if browser; then
  last=$(run_node stack-ai-check.mjs)
  [[ "$last" == "stack AI check passed" ]] && record "Verified quotes" PASS "stack-ai-check: every quote re-checked against its source" \
    || record "Verified quotes" FAIL "$last"
else
  record "Verified quotes" MANUAL "upload samples/evidence files, run Evaluate all, check every quote shows 'verified'"
fi

echo "== 3. 10 parallel AI requests handled"
report=$(compose exec -T worker python -m worker.evalset.run --provider "${LLM_PROVIDER:-demo}" --parallel 10 2>&1)
errors=$(sed -n 's/^- Errors: \([0-9]*\).*/\1/p' <<< "$report" | head -n1)
calls=$(sed -n 's/^- \([0-9]*\) calls in .* with 10 in parallel.*/\1/p' <<< "$report" | head -n1)
if [[ "$errors" == 0 && -n "$calls" ]]; then
  record "10 parallel AI requests" PASS "$calls calls with 10 in parallel (${LLM_PROVIDER:-demo}), 0 errors"
else
  record "10 parallel AI requests" FAIL "errors: ${errors:-?}"
fi

echo "== 4. No out-of-memory stops"
oom=""; restarts=0
for id in $(compose ps -q); do
  read -r name killed count < <(docker inspect -f '{{.Name}} {{.State.OOMKilled}} {{.RestartCount}}' "$id")
  [[ "$killed" == false ]] || oom="$oom ${name#/}"
  restarts=$(( restarts + count ))
done
mapfile -t ids < <(compose ps -q)
peak=$(docker stats --no-stream --format '{{.Name}} {{.MemUsage}}' "${ids[@]}" | sed 's/ \/ .*//' | paste -sd ',' -)
[[ -z "$oom" && $restarts -eq 0 ]] && record "No out-of-memory stops" PASS "no container OOM-killed or restarted; now: $peak" \
  || record "No out-of-memory stops" FAIL "OOM:${oom:- none}; restarts: $restarts"

echo "== 5. Sign-in email arrives"
if [[ "${NOTIFIER:-outbox}" == smtp ]]; then
  if [[ -n "${ACCEPTANCE_EMAIL:-}" ]]; then
    sent=$(compose exec -T api python -m app.cli mail-test --to "$ACCEPTANCE_EMAIL" 2>&1 | tail -n1)
    record "Sign-in email" MANUAL "$sent; confirm it is in the inbox (not spam), then sign in with a real invite"
  else
    record "Sign-in email" MANUAL "set ACCEPTANCE_EMAIL=<your inbox> and re-run, or follow OPERATIONS.md, Email"
  fi
elif browser; then
  last=$(run_node stack-auth-check.mjs)
  [[ "$last" == "stack check passed" ]] && record "Sign-in email" PASS "outbox: link emailed, used once, session works (SMTP on the VM)" \
    || record "Sign-in email" FAIL "$last"
else
  record "Sign-in email" MANUAL "NOTIFIER=outbox: switch to smtp (OPERATIONS.md, Email)"
fi

echo "== 6. Restore and full deletion proven"
restore=$(bash backup/backup.sh 2>&1 | tail -n1; bash backup/test-restore.sh 2>&1 | tail -n1)
deletion=$( [[ "${NOTIFIER:-outbox}" == outbox ]] && bash scripts/deletion-check.sh 2>&1 | grep -v 'Container eqms' | tail -n1 || echo "skipped (NOTIFIER=smtp)")
screen="not run"
browser && screen=$(run_node stack-deletion-check.mjs)
round_trip="not run (add --with-restore)"
if [[ "${1:-}" == "--with-restore" ]]; then
  file=$(ls -t "${BACKUP_DIR:-${ZR_ROOT:-/srv/zr}/backups/eqms}"/eqms-*.tar.enc | head -n1)
  marker="restore.marker.$(date -u +%s)@example.edu"
  compose run --rm --no-deps migrate python -m app.cli add-user "$marker" "Restore marker" faculty >/dev/null 2>&1
  bash backup/restore.sh "$file" --yes >/dev/null 2>&1
  left=$(psql_q -d eqms -c "SELECT count(*) FROM users WHERE email = '$marker'")
  # shellcheck disable=SC2086
  healthy=$(for _ in $(seq 1 30); do c=$(curl -s $CURL_OPTS -o /dev/null -w '%{http_code}' "$url/api/health"); [[ $c == 200 ]] && echo 200 && break; sleep 3; done)
  [[ "$left" == 0 && "$healthy" == 200 ]] && round_trip="restore.sh replaced live data with the backup and the stack came back" \
    || round_trip="FAILED (marker rows: $left, health: ${healthy:-none})"
fi
if [[ "$restore" == *PASS* && "$deletion" == "deletion check passed" && "$round_trip" != FAILED* && "$screen" != *Error* ]]; then
  record "Restore and deletion" PASS "test-restore PASS; deletion check passed; screen: $screen; round trip: $round_trip"
else
  record "Restore and deletion" FAIL "restore: $restore | deletion: $deletion | screen: $screen | round trip: $round_trip"
fi

echo "== 7. No document text in logs"
last=$(bash scripts/check-logs.sh 2>&1 | tail -n1)
[[ "$last" == PASS* ]] && record "No document text in logs" PASS "${last#PASS: }" || record "No document text in logs" FAIL "$last"

echo
echo "| Acceptance item | Result | Evidence |"
echo "|---|---|---|"
failed=0
for row in "${results[@]}"; do
  IFS='|' read -r item result evidence <<< "$row"
  echo "| $item | $result | $evidence |"
  [[ "$result" == FAIL ]] && failed=1
done
exit $failed
