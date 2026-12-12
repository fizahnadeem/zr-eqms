#!/usr/bin/env bash
# Guard (AUTH-3, owner decision 2026-12-08): the Dex identity provider and the Moodle stand-in (deploy/test) are test-only. It must never
# appear in a Compose file the VM uses, nor be referenced by the release. Run by scripts/test-backend.sh and
# scripts/release.sh; fails loudly if it finds one.
#
#   bash scripts/check-test-services.sh
set -euo pipefail
VM_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
found=0
while IFS= read -r -d '' file; do
  if grep -niE 'dexidp|(^|[^a-z])dex([^a-z]|$)|sso-test|moodle-test|bitnami|deploy/test' "$file" >/dev/null; then
    echo "FAILED: test-only service referenced in ${file#"$VM_DIR"/}" >&2
    found=1
  fi
done < <(find "$VM_DIR" -type f \( -name '*compose*.y*ml' -o -name 'release.sh' -o -name 'rollback.sh' \) -print0)
(( found == 0 )) || exit 1
echo "test services guard: no Dex or test Moodle in the VM's Compose files or release"
