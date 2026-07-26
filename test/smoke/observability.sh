#!/usr/bin/env bash
set -euo pipefail

base_url="${APP_BASE_URL:-http://127.0.0.1:8080}"
app_container="${APP_CONTAINER:-server_manager_local_app}"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

curl --fail --silent --show-error "$base_url/healthz" -o "$tmp/health.json"
python3 - "$tmp/health.json" <<'PY'
import json,sys
with open(sys.argv[1], encoding="utf-8") as source:
    value=json.load(source)
assert value["status"]=="ok" and value["service"]=="remotee"
build=value["build"]
for key in ("version","commit","buildTime","dirty","goVersion"):
    assert key in build, (key, build)
PY

unauthorized="$(curl -sS -o "$tmp/metrics-denied" -w '%{http_code}' "$base_url/metrics")"
test "$unauthorized" = 401

docker exec "$app_container" sh -lc '
  test -n "$SERVER_MANAGER_METRICS_TOKEN"
  curl --fail --silent --show-error \
    -H "Authorization: Bearer $SERVER_MANAGER_METRICS_TOKEN" \
    http://127.0.0.1/metrics
' >"$tmp/metrics.txt"
for metric in remotee_build_info remotee_uptime_seconds remotee_http_requests_total remotee_http_responses_total remotee_go_goroutines; do
  grep -q "^$metric" "$tmp/metrics.txt"
done

echo 'observability smoke passed'
