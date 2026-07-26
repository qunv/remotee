#!/usr/bin/env bash
set -euo pipefail

compose_file="${COMPOSE_FILE:-docker-compose.local.yml}"
base_url="${APP_BASE_URL:-http://127.0.0.1:8080}"
app_container="${APP_CONTAINER:-server_manager_local_app}"
proxy_container="${DOCKER_PROXY_CONTAINER:-server_manager_local_docker_proxy}"
office_container="${OFFICE_PREVIEW_CONTAINER:-server_manager_local_office_preview}"
postgres_container="${POSTGRES_CONTAINER:-server_manager_local_postgres}"
postgres_user="${POSTGRES_USER:-tuandvm}"
postgres_database="${POSTGRES_DATABASE:-benzen-database}"
legacy_container="${LEGACY_CONTAINER:-server_manager_local_rollback}"
legacy_image="${LEGACY_IMAGE:-server-manager-legacy:rollback-$(git rev-parse --short HEAD)}"
network_name="${ROLLBACK_NETWORK:-server_manager_local}"
workspace_state="${PRIVATE_DRIVE_STATE:-local-data/workspace/.private-drive/state.json}"
tmp="$(mktemp -d)"
go_restored=false

wait_health() {
  local container="$1"
  local attempts="${2:-90}"
  for _ in $(seq 1 "$attempts"); do
    [[ "$(docker inspect -f '{{.State.Health.Status}}' "$container" 2>/dev/null || true)" == healthy ]] && return 0
    sleep 1
  done
  docker logs --tail=200 "$container" >&2 || true
  return 1
}

restore_go() {
  if [[ "$go_restored" == true ]]; then
    return
  fi
  set +e
  docker rm -f "$legacy_container" >/dev/null 2>&1
  docker compose -f "$compose_file" start office-preview docker-proxy app >/dev/null 2>&1
  wait_health "$office_container" 90 >/dev/null 2>&1
  wait_health "$proxy_container" 60 >/dev/null 2>&1
  wait_health "$app_container" 90 >/dev/null 2>&1
  set -e
  go_restored=true
}
trap 'restore_go; rm -rf "$tmp"' EXIT

stable_database_digest() {
  docker exec -i "$postgres_container" psql -U "$postgres_user" -d "$postgres_database" -At <<'SQL' \
    | sha256sum | awk '{print $1}'
SELECT 'managed_sites|' || md5(COALESCE(string_agg(row_to_json(item)::text, E'\n'),'')) FROM (SELECT * FROM managed_sites ORDER BY id) item
UNION ALL SELECT 'server_settings|' || md5(COALESCE(string_agg(row_to_json(item)::text, E'\n'),'')) FROM (SELECT * FROM server_settings ORDER BY setting_key) item
UNION ALL SELECT 'docker_stacks|' || md5(COALESCE(string_agg(row_to_json(item)::text, E'\n'),'')) FROM (SELECT * FROM docker_stacks ORDER BY id) item
UNION ALL SELECT 'docker_stack_versions|' || md5(COALESCE(string_agg(row_to_json(item)::text, E'\n'),'')) FROM (SELECT * FROM docker_stack_versions ORDER BY id) item
UNION ALL SELECT 'file_shares|' || md5(COALESCE(string_agg(row_to_json(item)::text, E'\n'),'')) FROM (SELECT * FROM file_shares ORDER BY token) item
UNION ALL SELECT 'file_share_recipients|' || md5(COALESCE(string_agg(row_to_json(item)::text, E'\n'),'')) FROM (SELECT * FROM file_share_recipients ORDER BY share_token,user_id) item
ORDER BY 1;
SQL
}

state_digest() {
  docker exec "$app_container" sh -lc     'sha256sum /home/ubuntu/Workspace/.private-drive/state.json 2>/dev/null | cut -d" " -f1 || printf missing'
}

docker image inspect "$legacy_image" >/dev/null
curl --fail --silent --show-error "$base_url/healthz" -o "$tmp/go-before.json"
database_before="$(stable_database_digest)"
state_before="$(state_digest)"

# Reuse the exact runtime configuration and mounts from the release container,
# but remove Go-only Docker transport and force the rollback artifact read-only.
docker inspect "$app_container" --format '{{range .Config.Env}}{{println .}}{{end}}' \
  | grep -Ev '^(SERVER_MANAGER_DOCKER_HOST|SERVER_MANAGER_DOCKER_READ_ONLY|SERVER_MANAGER_FILE_INDEX_ENABLED|SERVER_MANAGER_LISTEN_PORT|SERVER_MANAGER_SESSION_COOKIE_NAME)=' \
  > "$tmp/legacy.env"
cat >> "$tmp/legacy.env" <<'ENV'
SERVER_MANAGER_DOCKER_READ_ONLY=true
SERVER_MANAGER_FILE_INDEX_ENABLED=false
SERVER_MANAGER_LISTEN_PORT=8081
SERVER_MANAGER_SESSION_COOKIE_NAME=JSESSIONID
ENV
chmod 600 "$tmp/legacy.env"

docker rm -f "$legacy_container" >/dev/null 2>&1 || true
rollback_started="$(date +%s)"
docker compose -f "$compose_file" stop app >/dev/null
docker run --detach --rm \
  --name "$legacy_container" \
  --network "$network_name" \
  --publish 8080:8081 \
  --env-file "$tmp/legacy.env" \
  --volumes-from "$app_container" \
  --volume /var/run/docker.sock:/var/run/docker.sock:ro \
  "$legacy_image" >/dev/null

for _ in $(seq 1 120); do
  curl --fail --silent --show-error "$base_url/" >/dev/null 2>&1 && break
  sleep 1
done
curl --fail --silent --show-error "$base_url/" >/dev/null
legacy_ready="$(date +%s)"

SMOKE_LEGACY=true APP_BASE_URL="$base_url" test/smoke/cutover.sh

docker rm -f "$legacy_container" >/dev/null
recovery_started="$(date +%s)"
docker compose -f "$compose_file" start office-preview docker-proxy app >/dev/null
wait_health "$office_container" 90
wait_health "$proxy_container" 60
wait_health "$app_container" 90
go_restored=true
recovery_ready="$(date +%s)"

APP_BASE_URL="$base_url" test/smoke/cutover.sh >/dev/null
APP_BASE_URL="$base_url" test/smoke/observability.sh >/dev/null
APP_CONTAINER="$app_container" DOCKER_PROXY_CONTAINER="$proxy_container" OFFICE_PREVIEW_CONTAINER="$office_container" test/smoke/docker_proxy.sh >/dev/null
curl --fail --silent --show-error "$base_url/healthz" -o "$tmp/go-after.json"

database_after="$(stable_database_digest)"
state_after="$(state_digest)"
printf 'rollback digest comparison: database=%s/%s state=%s/%s\n' \
  "$database_before" "$database_after" "$state_before" "$state_after"
test "$database_before" = "$database_after"
test "$state_before" = "$state_after"
python3 - "$tmp/go-before.json" "$tmp/go-after.json" <<'PY'
import json,sys
with open(sys.argv[1], encoding="utf-8") as source:
    before=json.load(source)
with open(sys.argv[2], encoding="utf-8") as source:
    after=json.load(source)
assert before["build"] == after["build"], (before["build"], after["build"])
PY

printf 'rollback drill passed: image=%s rollback_ready_seconds=%d go_recovery_seconds=%d database_digest=%s state_digest=%s\n' \
  "$legacy_image" "$((legacy_ready-rollback_started))" "$((recovery_ready-recovery_started))" \
  "$database_after" "$state_after"
