#!/usr/bin/env bash
# Daily reminders (eqms-reminders.timer):
# - evidence expiry: each active uploader whose evidence expires within REMINDER_DAYS (30), once per expiry date
# - access ending (phase 9): each person whose access ends within ACCESS_REMINDER_DAYS (7), once per end date
# - corrective actions (phase 11): each owner account whose actions are due within 7 days or overdue, once per due date
# - expired sign-in links and sessions (phase 11): deleted a day after they end
# Prints counts only.
#
#   bash scripts/reminders.sh
set -euo pipefail
# shellcheck source=../lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/../lib.sh"
compose exec -T api python -m app.cli send-expiry-reminders --days "$(env_get REMINDER_DAYS 30)"
compose exec -T api python -m app.cli send-access-reminders
compose exec -T api python -m app.cli send-action-reminders
compose exec -T api python -m app.cli send-sso-secret-reminders
compose exec -T api python -m app.cli purge-sign-ins
# Phase 11, slice 10: pull grades and last access from Moodle for every linked course (nothing to do without one).
compose exec -T api python -m app.cli moodle-sync
