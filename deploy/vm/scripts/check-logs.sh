#!/usr/bin/env bash
# Demo acceptance "no document text in logs" (rule 3.2.4): searches every container's log for text from the
# synthetic sample documents, the identifiers planted in them, email addresses and sign-in tokens.
# Run it after the stack checks have uploaded, processed, evaluated and deleted documents, so there was
# something to leak. Prints counts only.
#
#   bash scripts/check-logs.sh [--since 24h]
set -euo pipefail
# shellcheck source=../lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/../lib.sh"
SINCE="${2:-}"
[[ "${1:-}" == "--since" ]] || SINCE=""
# Phrases from samples/evidence (see frontend/scripts/stack-evidence-check.mjs) and the AI check documents.
PATTERNS=(
  'Board of Governors approved the vision' 'Quality Enhancement Cell' 'Annual Program Review' 'capstone rubric'
  'Data Structures' 'exit survey' 'لجنة ضمان الجودة' 'مصفوفة ربط مخرجات التعلم' 'الإجراءات التصحيحية'
  'خطة التحسين' 'مجلس الكلية' 'حل المشكلات' 'علوم الحاسب'
  'alnoor.example' '1234567'
  '@example.edu' '@example.test' 'token='
)
logs=$(mktemp)
trap 'rm -f "$logs"' EXIT
compose logs --no-color ${SINCE:+--since "$SINCE"} > "$logs" 2>&1
lines=$(wc -l < "$logs")
found=0
for pattern in "${PATTERNS[@]}"; do
  count=$(grep -cF -- "$pattern" "$logs" || true)
  if (( count > 0 )); then echo "  found ${count}x: \"${pattern:0:12}…\""; found=1; fi
done
echo "  scanned $lines log lines from $(compose ps -q | wc -l) containers for ${#PATTERNS[@]} patterns"
(( found == 0 )) && echo "PASS: no document text, identifiers, addresses or tokens in the logs" || { echo "FAILED"; exit 1; }
