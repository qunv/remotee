#!/usr/bin/env bash
set -euo pipefail

usage() {
  echo "Usage: ./tools/production-preflight.sh <release-manifest.json>" >&2
  exit 2
}
[[ $# -eq 1 ]] || usage
project_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
manifest="$(realpath "$1")"
[[ -f "$manifest" ]] || { echo "Release manifest not found: $manifest" >&2; exit 1; }
manifest_dir="$(dirname "$manifest")"
[[ -f "$project_root/config/app_config.json" ]] || { echo "Project config is missing: $project_root/config/app_config.json" >&2; exit 1; }
[[ -f "$manifest_dir/checksums.sha256" ]] || { echo "Release checksums are missing" >&2; exit 1; }
(
  cd "$manifest_dir"
  sha256sum --check --strict checksums.sha256 >/dev/null
)

read_manifest() {
  python3 - "$manifest" "$1" <<'PY'
import json,sys
with open(sys.argv[1], encoding="utf-8") as source:
    value=json.load(source)
current=value
for part in sys.argv[2].split('.'):
    current=current[part]
if current is None:
    raise SystemExit(1)
sys.stdout.write(str(current))
PY
}

runtime_commit="$(read_manifest runtimeCommit)"
release_file="$(read_manifest compose.releaseFile)"
release_compose="$manifest_dir/$release_file"
[[ -f "$release_compose" ]] || { echo "Release Compose file is missing: $release_compose" >&2; exit 1; }
app_image="${SERVER_MANAGER_APP_IMAGE:-$(read_manifest images.app.registryDigest 2>/dev/null || true)}"
proxy_image="${SERVER_MANAGER_DOCKER_PROXY_IMAGE:-$(read_manifest images.dockerProxy.registryDigest 2>/dev/null || true)}"
office_image="${SERVER_MANAGER_OFFICE_PREVIEW_IMAGE:-$(read_manifest images.officePreview.registryDigest 2>/dev/null || true)}"
legacy_image="${SERVER_MANAGER_LEGACY_IMAGE:-$(read_manifest images.legacyRollback.registryDigest 2>/dev/null || true)}"
allow_local="${SERVER_MANAGER_ALLOW_LOCAL_RELEASE_IMAGES:-false}"

for pair in "app:$app_image" "docker-proxy:$proxy_image" "office-preview:$office_image" "legacy:$legacy_image"; do
  name="${pair%%:*}"
  reference="${pair#*:}"
  [[ -n "$reference" ]] || { echo "Missing immutable image reference for $name" >&2; exit 1; }
  if [[ "$allow_local" != true && "$reference" != *@sha256:* ]]; then
    echo "Production image must use a registry digest: $name" >&2
    exit 1
  fi
 done

required_env=(
  SERVER_MANAGER_DATABASE_PASSWORD
  SERVER_MANAGER_SECURITY_SECRET
  SERVER_MANAGER_METRICS_TOKEN
  SERVER_MANAGER_OFFICE_PREVIEW_TOKEN
  SERVER_MANAGER_PRODUCTION_URL
  SERVER_MANAGER_BACKUP_ROOT
  SERVER_MANAGER_POSTGRES_CONTAINER
)
for name in "${required_env[@]}"; do
  [[ -n "${!name:-}" ]] || { echo "Missing required environment variable: $name" >&2; exit 1; }
 done

[[ ${#SERVER_MANAGER_DATABASE_PASSWORD} -ge 12 ]] || { echo "Database password is shorter than 12 characters" >&2; exit 1; }
[[ ${#SERVER_MANAGER_SECURITY_SECRET} -ge 32 ]] || { echo "Security secret is shorter than 32 characters" >&2; exit 1; }
[[ ${#SERVER_MANAGER_METRICS_TOKEN} -ge 32 ]] || { echo "Metrics token is shorter than 32 characters" >&2; exit 1; }
[[ ${#SERVER_MANAGER_OFFICE_PREVIEW_TOKEN} -ge 32 ]] || { echo "Office preview token is shorter than 32 characters" >&2; exit 1; }

if [[ "$SERVER_MANAGER_PRODUCTION_URL" != https://* && "${SERVER_MANAGER_ALLOW_HTTP_PRODUCTION:-false}" != true ]]; then
  echo "Production URL must use HTTPS unless SERVER_MANAGER_ALLOW_HTTP_PRODUCTION=true" >&2
  exit 1
fi

workspace_root="${SERVER_MANAGER_WORKSPACE_ROOT:-/home/ubuntu/Workspace}"
server_root="${SERVER_MANAGER_SERVER_ROOT:-/home/ubuntu/Server}"
stack_root="${SERVER_MANAGER_STACK_ROOT:-/opt/server-manager/stacks}"
for path in "$workspace_root" "$server_root" "$stack_root"; do
  [[ -d "$path" ]] || { echo "Required production directory is missing: $path" >&2; exit 1; }
 done
[[ -f "$workspace_root/.private-drive/state.json" ]] || {
  echo "Private Drive state is missing: $workspace_root/.private-drive/state.json" >&2
  exit 1
}

docker info >/dev/null
database_network="${SERVER_MANAGER_DATABASE_NETWORK:-server_manager_shared}"
docker network inspect "$database_network" >/dev/null
postgres_container="$SERVER_MANAGER_POSTGRES_CONTAINER"
docker inspect "$postgres_container" >/dev/null
[[ "$(docker inspect -f '{{.State.Running}}' "$postgres_container")" == true ]] || {
  echo "PostgreSQL container is not running: $postgres_container" >&2
  exit 1
}
database_user="${SERVER_MANAGER_DATABASE_USER:-tuandvm}"
database_name="${SERVER_MANAGER_DATABASE_NAME:-benzen-database}"
docker exec "$postgres_container" pg_isready -U "$database_user" -d "$database_name" >/dev/null
schema_present="$(docker exec "$postgres_container" psql -At -v ON_ERROR_STOP=1 -U "$database_user" -d "$database_name" -c "SELECT to_regclass('public.app_users') IS NOT NULL")"
if [[ "$schema_present" != t ]]; then
  echo "Database schema is missing app_users; apply db/migrations/001-019 before deployment" >&2
  exit 1
fi
admin_present="$(docker exec "$postgres_container" psql -At -v ON_ERROR_STOP=1 -U "$database_user" -d "$database_name" -c "SELECT EXISTS(SELECT 1 FROM app_users WHERE role='admin' AND active=TRUE)")"
if [[ "$admin_present" != t ]]; then
  [[ -n "${SERVER_MANAGER_BOOTSTRAP_ADMIN_PASSWORD:-}" ]] || {
    echo "Database has no active administrator; set SERVER_MANAGER_BOOTSTRAP_ADMIN_PASSWORD for first startup" >&2
    exit 1
  }
  [[ ${#SERVER_MANAGER_BOOTSTRAP_ADMIN_PASSWORD} -ge 12 ]] || {
    echo "Bootstrap administrator password is shorter than 12 characters" >&2
    exit 1
  }
fi

ensure_image() {
  local reference="$1"
  if ! docker image inspect "$reference" >/dev/null 2>&1; then
    docker pull "$reference"
  fi
}
ensure_image "$app_image"
ensure_image "$proxy_image"
ensure_image "$office_image"
ensure_image "$legacy_image"

verify_revision() {
  local name="$1"
  local reference="$2"
  local actual
  actual="$(docker image inspect "$reference" --format '{{index .Config.Labels "org.opencontainers.image.revision"}}')"
  [[ ${#actual} -ge 7 && "$runtime_commit" == "$actual"* ]] || {
    echo "Image revision mismatch: $name expected=$runtime_commit actual=${actual:-missing}" >&2
    exit 1
  }
}
verify_revision app "$app_image"
verify_revision docker-proxy "$proxy_image"
verify_revision office-preview "$office_image"

export SERVER_MANAGER_APP_IMAGE="$app_image"
export SERVER_MANAGER_DOCKER_PROXY_IMAGE="$proxy_image"
export SERVER_MANAGER_OFFICE_PREVIEW_IMAGE="$office_image"
docker compose --project-directory "$project_root" -f "$release_compose" config >/dev/null
mkdir -p "$SERVER_MANAGER_BACKUP_ROOT"
[[ -w "$SERVER_MANAGER_BACKUP_ROOT" ]] || { echo "Backup root is not writable" >&2; exit 1; }

printf 'production preflight passed: runtime=%s app=%s proxy=%s office=%s legacy=%s\n' \
  "$runtime_commit" "$app_image" "$proxy_image" "$office_image" "$legacy_image"
