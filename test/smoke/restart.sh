#!/usr/bin/env bash
set -euo pipefail

base_url="${APP_BASE_URL:-http://127.0.0.1:8080}"
container="${SMOKE_APP_CONTAINER:-server_manager_local_app}"
username="${SMOKE_USERNAME:-admin}"
password="${SMOKE_PASSWORD:-${SERVER_MANAGER_BOOTSTRAP_ADMIN_PASSWORD:?set SMOKE_PASSWORD or SERVER_MANAGER_BOOTSTRAP_ADMIN_PASSWORD}}"
archive_orphan="/tmp/server-manager-remotee-archives/restart-smoke-orphan.zip"
office_orphan="/home/ubuntu/Workspace/.private-drive/staging/office-preview-restart-smoke"

# Both lifecycle managers should remove old work left by a previous process.
docker exec "$container" sh -lc "
  mkdir -p '$(dirname "$archive_orphan")' '$office_orphan'
  printf orphan > '$archive_orphan'
  printf orphan > '$office_orphan/temporary'
  touch -d '3 hours ago' '$archive_orphan' '$office_orphan' '$office_orphan/temporary'
"

docker restart "$container" >/dev/null
for _ in $(seq 1 60); do
  if docker inspect -f '{{.State.Health.Status}}' "$container" 2>/dev/null | grep -q healthy; then
    break
  fi
  sleep 2
done
test "$(docker inspect -f '{{.State.Health.Status}}' "$container")" = healthy

docker exec "$container" sh -lc "test ! -e '$archive_orphan' && test ! -e '$office_orphan'"
curl -fsS "$base_url/readyz" >/dev/null
cookie_jar="$(mktemp)"
trap 'rm -f "$cookie_jar"' EXIT
curl -fsS -c "$cookie_jar" -b "$cookie_jar" -H 'Content-Type: application/json' \
  -d "$(python3 -c 'import json,sys; print(json.dumps({"username":sys.argv[1],"password":sys.argv[2]}))' "$username" "$password")" \
  "$base_url/api/auth/login" >/dev/null
curl -fsS -c "$cookie_jar" -b "$cookie_jar" "$base_url/api/auth/me" >/dev/null

printf 'restart smoke passed: health=healthy orphan-cleanup=yes login=yes\n'
