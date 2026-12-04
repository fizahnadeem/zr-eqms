#!/usr/bin/env bash
# Daily evidence expiry reminders (eqms-reminders.timer): emails each active uploader whose evidence expires within
# REMINDER_DAYS (30), once per expiry date. Prints counts only.
#
#   bash scripts/reminders.sh
set -euo pipefail
# shellcheck source=../lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/../lib.sh"
compose exec -T api python -m app.cli send-expiry-reminders --days "$(env_get REMINDER_DAYS 30)"
