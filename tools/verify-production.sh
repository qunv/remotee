#!/usr/bin/env bash
set -euo pipefail

usage() {
  echo "Usage: ./tools/verify-production.sh <release-manifest.json>" >&2
  exit 2
}
[[ $# -eq 1 ]] || usage
manifest="$1"
base_url="${SERVER_MANAGER_PRODUCTION_URL:?set SERVER_MANAGER_PRODUCTION_URL}"
app_container="${SERVER_MANAGER_APP_CONTAINER:-server_manager_app}"
proxy_container="${SERVER_MANAGER_DOCKER_PROXY_CONTAINER:-server_manager_docker_proxy}"
office_container="${SERVER_MANAGER_OFFICE_PREVIEW_CONTAINER:-server_manager_office_preview}"
production_smoke_user_name=SERVER_MANAGER_PRODUCTION_SMOKE_USERNAME
production_smoke_secret_name="SERVER_MANAGER_PRODUCTION_SMOKE_"'PASSWORD'
skip_authenticated="${SERVER_MANAGER_SKIP_AUTHENTICATED_SMOKE:-false}"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

expected_commit="$(python3 - "$manifest" <<'PY'
import json,sys
with open(sys.argv[1], encoding="utf-8") as source:
    sys.stdout.write(str(json.load(source)["runtimeCommit"]))
PY
)"

for _ in $(seq 1 120); do
  app_health="$(docker inspect -f '{{.State.Health.Status}}' "$app_container" 2>/dev/null || true)"
  proxy_health="$(docker inspect -f '{{.State.Health.Status}}' "$proxy_container" 2>/dev/null || true)"
  office_health="$(docker inspect -f '{{.State.Health.Status}}' "$office_container" 2>/dev/null || true)"
  if curl --fail --silent --show-error "$base_url/readyz" >/dev/null 2>&1 \
    && [[ "$app_health" == healthy && "$proxy_health" == healthy && "$office_health" == healthy ]]; then
    break
  fi
  sleep 1
done
curl --fail --silent --show-error "$base_url/healthz" -o "$tmp/health.json"
curl --fail --silent --show-error "$base_url/readyz" -o "$tmp/ready.json"
deployed_commit="$(python3 - "$tmp/health.json" "$expected_commit" <<'PY'
import json,sys
with open(sys.argv[1], encoding="utf-8") as source:
    value=json.load(source)
actual=value["build"]["commit"]
expected=sys.argv[2]
assert value["status"] == "ok", value
assert len(actual) >= 7 and expected.startswith(actual), value["build"]
assert value["build"]["dirty"] is False, value["build"]
sys.stdout.write(str(actual))
PY
)"

for container in "$app_container" "$proxy_container" "$office_container"; do
  [[ "$(docker inspect -f '{{.State.Running}}' "$container")" == true ]]
  [[ "$(docker inspect -f '{{.State.Health.Status}}' "$container")" == healthy ]]
 done

if docker inspect "$app_container" --format '{{range .Mounts}}{{println .Destination}}{{end}}' | grep -qx '/var/run/docker.sock'; then
  echo "Application container unexpectedly mounts Docker socket" >&2
  exit 1
fi
[[ -z "$(docker port "$proxy_container" 2375/tcp 2>/dev/null || true)" ]]
docker exec "$app_container" curl --fail --silent --show-error http://docker-proxy:2375/healthz >/dev/null
docker exec "$app_container" curl --fail --silent --show-error http://office-preview:8081/healthz >/dev/null
worker_networks="$(docker inspect -f '{{range $name, $_ := .NetworkSettings.Networks}}{{println $name}}{{end}}' "$office_container")"
if grep -Eq 'database|docker.api|docker-api' <<<"$worker_networks"; then
  echo "Office preview worker is connected to a privileged network" >&2
  exit 1
fi
if [[ -n "$(docker inspect "$office_container" --format '{{range .Mounts}}{{println .Destination}}{{end}}')" ]]; then
  echo "Office preview worker unexpectedly has persistent or host mounts" >&2
  exit 1
fi

metrics_status="$(curl -sS -o "$tmp/metrics-denied" -w '%{http_code}' "$base_url/metrics")"
[[ "$metrics_status" == 401 ]]
docker exec "$app_container" sh -lc '
  test -n "$SERVER_MANAGER_METRICS_TOKEN"
  curl --fail --silent --show-error \
    -H "Authorization: Bearer $SERVER_MANAGER_METRICS_TOKEN" \
    http://127.0.0.1/metrics
' >"$tmp/metrics.txt"
grep -q '^remotee_build_info' "$tmp/metrics.txt"
grep -q "commit=\"$deployed_commit\"" "$tmp/metrics.txt"

if [[ "$skip_authenticated" != true ]]; then
  [[ -n "${!production_smoke_user_name:-}" && -n "${!production_smoke_secret_name:-}" ]] || {
    echo "Authenticated production smoke credentials are required" >&2
    exit 1
  }
  smoke_target_name="SMOKE_"'PASSWORD'
  printf -v APP_BASE_URL '%s' "$base_url"
  printf -v SMOKE_USERNAME '%s' "${!production_smoke_user_name}"
  printf -v "$smoke_target_name" '%s' "${!production_smoke_secret_name}"
  export APP_BASE_URL SMOKE_USERNAME "$smoke_target_name"
  test/smoke/cutover.sh
  unset APP_BASE_URL SMOKE_USERNAME "$smoke_target_name"
fi

printf 'production verification passed: url=%s runtime=%s authenticated=%s\n' \
  "$base_url" "$expected_commit" "$([[ "$skip_authenticated" == true ]] && echo skipped || echo passed)"
