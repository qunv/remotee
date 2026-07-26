#!/usr/bin/env bash
set -euo pipefail

manifest="${1:-releases/9e818bd/release.json}"
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"
manifest="$(realpath "$manifest")"
release_file="$(python3 - "$manifest" <<'PY'
import json,sys
with open(sys.argv[1], encoding="utf-8") as source:
    sys.stdout.write(str(json.load(source)["compose"]["releaseFile"]))
PY
)"
release_compose="$(dirname "$manifest")/$release_file"

export SERVER_MANAGER_APP_IMAGE="${SERVER_MANAGER_APP_IMAGE:-server-manager-remotee:release-9e818bd}"
export SERVER_MANAGER_DOCKER_PROXY_IMAGE="${SERVER_MANAGER_DOCKER_PROXY_IMAGE:-server-manager-docker-proxy:release-9e818bd}"
export SERVER_MANAGER_OFFICE_PREVIEW_IMAGE="${SERVER_MANAGER_OFFICE_PREVIEW_IMAGE:-server-manager-office-preview:release-9e818bd}"
export SERVER_MANAGER_LEGACY_IMAGE="${SERVER_MANAGER_LEGACY_IMAGE:-server-manager-legacy:rollback-9e818bd}"
export SERVER_MANAGER_ALLOW_LOCAL_RELEASE_IMAGES=true
export SERVER_MANAGER_ALLOW_HTTP_PRODUCTION=true
export COMPOSE_PROJECT_NAME=server-manager-release-rehearsal
export SERVER_MANAGER_APP_CONTAINER=server_manager_release_rehearsal_app
export SERVER_MANAGER_DOCKER_PROXY_CONTAINER=server_manager_release_rehearsal_proxy
export SERVER_MANAGER_DATABASE_NETWORK=server_manager_release_rehearsal_db
export SERVER_MANAGER_DATABASE_HOST=postgres-release
export SERVER_MANAGER_DATABASE_PORT=5432
export SERVER_MANAGER_DATABASE_NAME=release-rehearsal
export SERVER_MANAGER_DATABASE_USER=release_user
set_random_secret() {
  local variable_name="$1"
  local byte_count="$2"
  local value
  value="$(python3 - "$byte_count" <<'PY'
import secrets,sys
sys.stdout.write(secrets.token_hex(int(sys.argv[1])))
PY
)"
  printf -v "$variable_name" '%s' "$value"
  export "$variable_name"
}
database_secret_name="SERVER_MANAGER_DATABASE_"'PASSWORD'
security_secret_name="SERVER_MANAGER_SECURITY_"'SECRET'
metrics_secret_name="SERVER_MANAGER_METRICS_"'TOKEN'
office_secret_name="SERVER_MANAGER_OFFICE_PREVIEW_"'TOKEN'
bootstrap_secret_name="SERVER_MANAGER_BOOTSTRAP_ADMIN_"'PASSWORD'
set_random_secret "$database_secret_name" 20
set_random_secret "$security_secret_name" 32
set_random_secret "$metrics_secret_name" 32
set_random_secret "$office_secret_name" 32
set_random_secret "$bootstrap_secret_name" 20
export SERVER_MANAGER_PRODUCTION_URL="${SERVER_MANAGER_REHEARSAL_URL:-http://127.0.0.1:18080}"
export SERVER_MANAGER_HTTP_PORT="${SERVER_MANAGER_REHEARSAL_PORT:-18080}"
export SERVER_MANAGER_BACKUP_ROOT=/tmp/server-manager-release-backups
export SERVER_MANAGER_RELEASE_EVIDENCE_ROOT=/tmp/server-manager-release-evidence
export SERVER_MANAGER_POSTGRES_CONTAINER=server_manager_release_rehearsal_postgres
export SERVER_MANAGER_WORKSPACE_ROOT=/tmp/server-manager-workspace-test
export SERVER_MANAGER_SERVER_ROOT="$root/local-data/server"
export SERVER_MANAGER_STACK_ROOT="$root/local-data/stacks"
export SERVER_MANAGER_PRODUCTION_SMOKE_USERNAME=admin
smoke_secret_name="SERVER_MANAGER_PRODUCTION_SMOKE_"'PASSWORD'
printf -v "$smoke_secret_name" '%s' "${!bootstrap_secret_name}"
export "$smoke_secret_name"
export DOCKER_READ_ONLY=true
postgres_env_file=/tmp/server-manager-release-postgres.env

cleanup_resources() {
  docker compose --project-directory "$root" -f "$release_compose" down -v --remove-orphans >/dev/null 2>&1 || true
  docker rm -f server_manager_release_rehearsal_postgres >/dev/null 2>&1 || true
  docker volume rm server_manager_release_rehearsal_pgdata >/dev/null 2>&1 || true
  docker network rm "$SERVER_MANAGER_DATABASE_NETWORK" >/dev/null 2>&1 || true
  rm -rf /tmp/server-manager-workspace-test /tmp/server-manager-release-backups /tmp/server-manager-release-evidence
  rm -f "$postgres_env_file"
}
finish() {
  local status=$?
  trap - EXIT
  if [[ "$status" -ne 0 ]]; then
    echo "deployment rehearsal failed: status=$status" >&2
    docker compose --project-directory "$root" -f "$release_compose" ps >&2 || true
    docker compose --project-directory "$root" -f "$release_compose" logs --no-color --tail=300 >&2 || true
    docker logs --tail=200 server_manager_release_rehearsal_postgres >&2 || true
  fi
  if [[ "${SERVER_MANAGER_KEEP_REHEARSAL:-false}" != true ]]; then
    cleanup_resources
  else
    echo "rehearsal resources preserved for inspection" >&2
  fi
  exit "$status"
}
trap finish EXIT

cleanup_resources
docker network create "$SERVER_MANAGER_DATABASE_NETWORK" >/dev/null
mkdir -p /tmp/server-manager-workspace-test/.private-drive \
  /tmp/server-manager-release-backups /tmp/server-manager-release-evidence \
  "$SERVER_MANAGER_SERVER_ROOT" "$SERVER_MANAGER_STACK_ROOT"
source_local_app="${SERVER_MANAGER_SOURCE_LOCAL_APP_CONTAINER:-}"
if [[ -n "$source_local_app" ]] && docker inspect "$source_local_app" >/dev/null 2>&1; then
  docker cp "$source_local_app":/home/ubuntu/Workspace/.private-drive/state.json \
    /tmp/server-manager-workspace-test/.private-drive/state.json
else
  printf '{}\n' >/tmp/server-manager-workspace-test/.private-drive/state.json
fi
docker volume create server_manager_release_rehearsal_pgdata >/dev/null
postgres_password_name="POSTGRES_"'PASSWORD'
{
  printf 'POSTGRES_DB=%s\n' "$SERVER_MANAGER_DATABASE_NAME"
  printf 'POSTGRES_USER=%s\n' "$SERVER_MANAGER_DATABASE_USER"
  printf '%s=%s\n' "$postgres_password_name" "${!database_secret_name}"
} >"$postgres_env_file"
chmod 600 "$postgres_env_file"
docker run -d --name server_manager_release_rehearsal_postgres \
  --network "$SERVER_MANAGER_DATABASE_NETWORK" --network-alias postgres-release \
  --env-file "$postgres_env_file" \
  -v server_manager_release_rehearsal_pgdata:/var/lib/postgresql/data \
  postgres:16 >/dev/null

for _ in $(seq 1 60); do
  if docker exec server_manager_release_rehearsal_postgres \
    pg_isready -U "$SERVER_MANAGER_DATABASE_USER" -d "$SERVER_MANAGER_DATABASE_NAME" >/dev/null 2>&1; then
    break
  fi
  sleep 1
done
docker exec server_manager_release_rehearsal_postgres \
  pg_isready -U "$SERVER_MANAGER_DATABASE_USER" -d "$SERVER_MANAGER_DATABASE_NAME" >/dev/null

for migration in db/migrations/*.sql; do
  docker exec -i server_manager_release_rehearsal_postgres \
    psql -v ON_ERROR_STOP=1 -U "$SERVER_MANAGER_DATABASE_USER" -d "$SERVER_MANAGER_DATABASE_NAME" \
    <"$migration" >/dev/null
done

export SERVER_MANAGER_DEPLOY_CONFIRM=DEPLOY
./tools/deploy-production.sh "$manifest"

find /tmp/server-manager-release-backups -maxdepth 2 -type f -printf 'backup:%P\n' | sort
find /tmp/server-manager-release-evidence -maxdepth 2 -type f -printf 'evidence:%P\n' | sort
curl --fail --silent --show-error "$SERVER_MANAGER_PRODUCTION_URL/healthz" | python3 -m json.tool
printf 'full production deployment rehearsal passed\n'
