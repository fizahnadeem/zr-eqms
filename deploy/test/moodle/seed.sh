#!/usr/bin/env bash
# TEST ONLY. Waits for the Moodle stand-in to finish installing, then seeds it (seed.php). Run from deploy/vm.
set -euo pipefail
export MSYS_NO_PATHCONV=1
files=(-f docker-compose.yml -f ../test/moodle/compose.yaml)
for _ in $(seq 1 120); do
  if docker compose "${files[@]}" exec -T moodle test -f /bitnami/moodle/config.php 2>/dev/null \
    && docker compose "${files[@]}" exec -T moodle php -r '$c = stream_context_create(["ssl" => ["verify_peer" => false, "verify_peer_name" => false]]); exit(@file_get_contents("https://localhost/login/index.php", false, $c) === false ? 1 : 0);' 2>/dev/null; then
    docker compose "${files[@]}" exec -T moodle php /seed/seed.php
    # seed.php runs as root: hand its cache and lock files back to the web server, or Moodle cannot lock them.
    docker compose "${files[@]}" exec -T moodle chown -R daemon:root /bitnami/moodledata
    exit 0
  fi
  sleep 5
done
echo "Moodle did not finish installing in 10 minutes: docker compose ${files[*]} logs moodle" >&2
exit 1
