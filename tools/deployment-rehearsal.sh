#!/usr/bin/env bash
set -euo pipefail

usage() {
  echo "Usage: ./tools/deployment-rehearsal.sh <remotee-release-manifest.json>" >&2
  exit 2
}
[[ $# -eq 1 ]] || usage
manifest="$1"
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"
manifest="$(realpath "$manifest")"
[[ -f "$manifest" ]] || { echo "Release manifest not found: $manifest" >&2; exit 1; }
readarray -t manifest_values < <(python3 - "$manifest" <<'PY'
import json,sys
with open(sys.argv[1], encoding="utf-8") as source:
    value=json.load(source)
if int(value.get("formatVersion", 0)) < 2:
    raise SystemExit("A formatVersion 2 Remotee manifest is required")
print(value["compose"]["releaseFile"])
for key in ("app", "dockerProxy", "officePreview", "legacyRollback"):
    image=value["images"][key]
    print(image.get("registryDigest") or image["localReference"])
PY
)
release_file="${manifest_values[0]}"
release_compose="$(dirname "$manifest")/$release_file"

export REMOTEE_APP_IMAGE="${REMOTEE_APP_IMAGE:-${manifest_values[1]}}"
export REMOTEE_DOCKER_PROXY_IMAGE="${REMOTEE_DOCKER_PROXY_IMAGE:-${manifest_values[2]}}"
export REMOTEE_OFFICE_PREVIEW_IMAGE="${REMOTEE_OFFICE_PREVIEW_IMAGE:-${manifest_values[3]}}"
export REMOTEE_LEGACY_IMAGE="${REMOTEE_LEGACY_IMAGE:-${manifest_values[4]}}"
export REMOTEE_ALLOW_LOCAL_RELEASE_IMAGES=true
export REMOTEE_ALLOW_HTTP_PRODUCTION=true
export COMPOSE_PROJECT_NAME=remotee-release-rehearsal
export REMOTEE_APP_CONTAINER=remotee_release_rehearsal_app
export REMOTEE_DOCKER_PROXY_CONTAINER=remotee_release_rehearsal_proxy
export REMOTEE_DATABASE_NETWORK=remotee_release_rehearsal_db
export REMOTEE_DATABASE_HOST=postgres-release
export REMOTEE_DATABASE_PORT=5432
export REMOTEE_DATABASE_NAME=release-rehearsal
export REMOTEE_DATABASE_USER=release_user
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
database_secret_name="REMOTEE_DATABASE_"'PASSWORD'
security_secret_name="REMOTEE_SECURITY_"'SECRET'
metrics_secret_name="REMOTEE_METRICS_"'TOKEN'
office_secret_name="REMOTEE_OFFICE_PREVIEW_"'TOKEN'
bootstrap_secret_name="REMOTEE_BOOTSTRAP_ADMIN_"'PASSWORD'
set_random_secret "$database_secret_name" 20
set_random_secret "$security_secret_name" 32
set_random_secret "$metrics_secret_name" 32
set_random_secret "$office_secret_name" 32
set_random_secret "$bootstrap_secret_name" 20
export REMOTEE_PRODUCTION_URL="${REMOTEE_REHEARSAL_URL:-http://127.0.0.1:18080}"
export REMOTEE_HTTP_PORT="${REMOTEE_REHEARSAL_PORT:-18080}"
export REMOTEE_BACKUP_ROOT=/tmp/remotee-release-backups
export REMOTEE_RELEASE_EVIDENCE_ROOT=/tmp/remotee-release-evidence
export REMOTEE_POSTGRES_CONTAINER=remotee_release_rehearsal_postgres
export REMOTEE_WORKSPACE_ROOT=/tmp/remotee-workspace-test
export REMOTEE_SERVER_ROOT="$root/local-data/server"
export REMOTEE_STACK_ROOT="$root/local-data/stacks"
export REMOTEE_PRODUCTION_SMOKE_USERNAME=admin
smoke_secret_name="REMOTEE_PRODUCTION_SMOKE_"'PASSWORD'
printf -v "$smoke_secret_name" '%s' "${!bootstrap_secret_name}"
export "$smoke_secret_name"
export REMOTEE_DOCKER_READ_ONLY=true
postgres_env_file=/tmp/remotee-release-postgres.env

cleanup_resources() {
  docker compose --project-directory "$root" -f "$release_compose" down -v --remove-orphans >/dev/null 2>&1 || true
  docker rm -f remotee_release_rehearsal_postgres >/dev/null 2>&1 || true
  docker volume rm remotee_release_rehearsal_pgdata >/dev/null 2>&1 || true
  docker network rm "$REMOTEE_DATABASE_NETWORK" >/dev/null 2>&1 || true
  rm -rf /tmp/remotee-workspace-test /tmp/remotee-release-backups /tmp/remotee-release-evidence
  rm -f "$postgres_env_file"
}
finish() {
  local status=$?
  trap - EXIT
  if [[ "$status" -ne 0 ]]; then
    echo "deployment rehearsal failed: status=$status" >&2
    docker compose --project-directory "$root" -f "$release_compose" ps >&2 || true
    docker compose --project-directory "$root" -f "$release_compose" logs --no-color --tail=300 >&2 || true
    docker logs --tail=200 remotee_release_rehearsal_postgres >&2 || true
  fi
  if [[ "${REMOTEE_KEEP_REHEARSAL:-false}" != true ]]; then
    cleanup_resources
  else
    echo "rehearsal resources preserved for inspection" >&2
  fi
  exit "$status"
}
trap finish EXIT

cleanup_resources
docker network create "$REMOTEE_DATABASE_NETWORK" >/dev/null
mkdir -p /tmp/remotee-workspace-test/.private-drive \
  /tmp/remotee-release-backups /tmp/remotee-release-evidence \
  "$REMOTEE_SERVER_ROOT" "$REMOTEE_STACK_ROOT"
source_local_app="${REMOTEE_SOURCE_LOCAL_APP_CONTAINER:-}"
if [[ -n "$source_local_app" ]] && docker inspect "$source_local_app" >/dev/null 2>&1; then
  docker cp "$source_local_app":/home/ubuntu/Workspace/.private-drive/state.json \
    /tmp/remotee-workspace-test/.private-drive/state.json
else
  printf '{}\n' >/tmp/remotee-workspace-test/.private-drive/state.json
fi
docker volume create remotee_release_rehearsal_pgdata >/dev/null
postgres_password_name="POSTGRES_"'PASSWORD'
{
  printf 'POSTGRES_DB=%s\n' "$REMOTEE_DATABASE_NAME"
  printf 'POSTGRES_USER=%s\n' "$REMOTEE_DATABASE_USER"
  printf '%s=%s\n' "$postgres_password_name" "${!database_secret_name}"
} >"$postgres_env_file"
chmod 600 "$postgres_env_file"
docker run -d --name remotee_release_rehearsal_postgres \
  --network "$REMOTEE_DATABASE_NETWORK" --network-alias postgres-release \
  --env-file "$postgres_env_file" \
  -v remotee_release_rehearsal_pgdata:/var/lib/postgresql/data \
  postgres:16 >/dev/null

for _ in $(seq 1 60); do
  if docker exec remotee_release_rehearsal_postgres \
    pg_isready -U "$REMOTEE_DATABASE_USER" -d "$REMOTEE_DATABASE_NAME" >/dev/null 2>&1; then
    break
  fi
  sleep 1
done
docker exec remotee_release_rehearsal_postgres \
  pg_isready -U "$REMOTEE_DATABASE_USER" -d "$REMOTEE_DATABASE_NAME" >/dev/null

for migration in db/migrations/*.sql; do
  docker exec -i remotee_release_rehearsal_postgres \
    psql -v ON_ERROR_STOP=1 -U "$REMOTEE_DATABASE_USER" -d "$REMOTEE_DATABASE_NAME" \
    <"$migration" >/dev/null
done

export REMOTEE_DEPLOY_CONFIRM=DEPLOY
./tools/deploy-production.sh "$manifest"

find /tmp/remotee-release-backups -maxdepth 2 -type f -printf 'backup:%P\n' | sort
find /tmp/remotee-release-evidence -maxdepth 2 -type f -printf 'evidence:%P\n' | sort
curl --fail --silent --show-error "$REMOTEE_PRODUCTION_URL/healthz" | python3 -m json.tool
printf 'full production deployment rehearsal passed\n'
