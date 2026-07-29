#!/usr/bin/env bash
set -euo pipefail

project_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
temporary="$(mktemp -d)"
copy_root="$temporary/remotee"
cleanup() {
  docker image rm -f remotee-standalone-app:check remotee-standalone-proxy:check remotee-standalone-office:check >/dev/null 2>&1 || true
  if ! rm -rf "$temporary" 2>/dev/null; then
    docker run --rm -v "$temporary:/cleanup" --entrypoint sh postgres:16 \
      -c 'rm -rf /cleanup/* /cleanup/.[!.]* /cleanup/..?*' >/dev/null 2>&1 || true
    rm -rf "$temporary" 2>/dev/null || true
  fi
}
trap cleanup EXIT

required=(
  Dockerfile Makefile go.mod go.sum
  config/remotee.json
  db/migrations/001_init.sql
  docker-compose.yml docker-compose.local.yml docker-compose.release.yml
  ui/package.json ui/package-lock.json ui/index.html ui/src/main.tsx
  tools/backup-remotee.sh tools/deploy-production.sh
)
for path in "${required[@]}"; do
  [[ -e "$project_root/$path" ]] || {
    echo "standalone project is missing: $path" >&2
    exit 1
  }
done

find_source_symlinks() {
  find "$project_root" \
    \( -path "$project_root/.git" \
       -o -path "$project_root/local-data" \
       -o -path "$project_root/release-evidence" \
       -o -path "$project_root/release-observation" \
       -o -path "$project_root/ui/node_modules" \
       -o -path "$project_root/ui/dist" \) -prune -o \
    -type l -print
}
if find_source_symlinks | grep -q .; then
  echo "standalone project must not rely on symlinks" >&2
  find_source_symlinks >&2
  exit 1
fi

python3 - "$project_root" <<'PYSCAN'
from pathlib import Path
import sys

root = Path(sys.argv[1])
forbidden = (
    "remotee/test/smoke/",
    "COPY remotee/",
    "Dockerfile.remotee",
    "../config/remotee.json",
    "src/web/routes/file_routes.cpp",
)
violations = []
ignored_roots = {".git", "local-data", "release-evidence", "release-observation", "node_modules", "dist"}
for path in root.rglob("*"):
    if ignored_roots.intersection(path.relative_to(root).parts):
        continue
    if not path.is_file() or path.name == "check-standalone.sh":
        continue
    if path.suffix != ".sh" and path.name not in {"Makefile", "Dockerfile"}:
        continue
    text = path.read_text(encoding="utf-8", errors="ignore")
    for needle in forbidden:
        if needle in text:
            violations.append(f"{path.relative_to(root)}: {needle}")
if violations:
    sys.stderr.write("standalone project still contains a parent-repository path\n")
    sys.stderr.write("\n".join(violations) + "\n")
    raise SystemExit(1)
PYSCAN

mkdir -p "$copy_root"
(
  cd "$project_root"
  tar \
    --exclude='./.git' \
    --exclude='./.env' \
    --exclude='./local-data' \
    --exclude='./release-evidence' \
    --exclude='./release-observation' \
    --exclude='./ui/node_modules' \
    --exclude='./ui/dist' \
    -cf - .
) | tar -xf - -C "$copy_root"

cd "$copy_root"
python3 -m json.tool config/remotee.json >/dev/null
(
  cd ui
  npm ci
  npm run build
)
before="$(sha256sum internal/files/text_contract_generated.go | awk '{print $1}')"
go generate ./internal/files
after="$(sha256sum internal/files/text_contract_generated.go | awk '{print $1}')"
[[ "$before" == "$after" ]] || {
  echo "go generate changed the committed text contract" >&2
  exit 1
}

gofmt -w .
go test ./...
go vet ./...
CGO_ENABLED=0 go build ./cmd/server ./cmd/migrate ./cmd/docker-proxy ./cmd/office-preview

generated_value="$(python3 - <<'PY'
import secrets
import sys
sys.stdout.write(secrets.token_hex(24))
PY
)"
database_name="REMOTEE_DATABASE_"'PASSWORD'
security_name="REMOTEE_SECURITY_"'SECRET'
metrics_name="REMOTEE_METRICS_"'TOKEN'
bootstrap_name="REMOTEE_BOOTSTRAP_ADMIN_"'PASSWORD'
office_name="REMOTEE_OFFICE_PREVIEW_"'TOKEN'
printf -v "$office_name" '%s' "${generated_value}${generated_value}"
export "$office_name"
env "$database_name=${generated_value:0:24}" \
  "$security_name=$generated_value" \
  "$metrics_name=${generated_value}${generated_value}" \
  "$office_name=${generated_value}${generated_value}" \
  docker compose config >/dev/null
env "$database_name=${generated_value:0:24}" \
  "$security_name=$generated_value" \
  "$bootstrap_name=${generated_value:0:24}" \
  "$metrics_name=${generated_value}${generated_value}" \
  "$office_name=${generated_value}${generated_value}" \
  docker compose -f docker-compose.local.yml config >/dev/null
env "$database_name=${generated_value:0:24}" \
  "$security_name=$generated_value" \
  "$metrics_name=${generated_value}${generated_value}" \
  "$office_name=${generated_value}${generated_value}" \
  REMOTEE_APP_IMAGE=remotee-standalone-app:test \
  REMOTEE_DOCKER_PROXY_IMAGE=remotee-standalone-proxy:test \
  REMOTEE_OFFICE_PREVIEW_IMAGE=remotee-standalone-office:test \
  docker compose -f docker-compose.release.yml config >/dev/null

if [[ "${STANDALONE_DOCKER_BUILD:-false}" == true ]]; then
  docker build --target app -t remotee-standalone-app:check .
  docker build --target docker-proxy -t remotee-standalone-proxy:check .
  docker build --target office-preview -t remotee-standalone-office:check .
fi

if [[ "${STANDALONE_RUNTIME:-false}" == true ]]; then
  suffix="${RANDOM}$$"
  port="${STANDALONE_PORT:-18081}"
  project="remotee-standalone-$suffix"
  app_container="remotee_standalone_app_$suffix"
  proxy_container="remotee_standalone_proxy_$suffix"
  office_container="remotee_standalone_office_$suffix"
  postgres_container="remotee_standalone_postgres_$suffix"
  local_network="remotee_standalone_local_$suffix"
  docker_network="remotee_standalone_docker_$suffix"
  office_network="remotee_standalone_office_network_$suffix"
  app_image="remotee-standalone-app:$suffix"
  proxy_image="remotee-standalone-proxy:$suffix"
  office_image="remotee-standalone-office:$suffix"

  runtime_cleanup() {
    COMPOSE_PROJECT_NAME="$project" \
    REMOTEE_LOCAL_APP_CONTAINER="$app_container" \
    REMOTEE_LOCAL_DOCKER_PROXY_CONTAINER="$proxy_container" \
    REMOTEE_LOCAL_OFFICE_PREVIEW_CONTAINER="$office_container" \
    REMOTEE_LOCAL_POSTGRES_CONTAINER="$postgres_container" \
    REMOTEE_LOCAL_NETWORK="$local_network" \
    REMOTEE_LOCAL_DOCKER_NETWORK="$docker_network" \
    REMOTEE_LOCAL_OFFICE_NETWORK="$office_network" \
    REMOTEE_DATABASE_PASSWORD="${generated_value:0:24}" \
    REMOTEE_SECURITY_SECRET="$generated_value" \
    REMOTEE_BOOTSTRAP_ADMIN_PASSWORD="${generated_value:0:24}" \
    REMOTEE_METRICS_TOKEN="${generated_value}${generated_value}" \
      docker compose -f docker-compose.local.yml down -v --remove-orphans >/dev/null 2>&1 || true
    docker image rm -f "$app_image" "$proxy_image" "$office_image" >/dev/null 2>&1 || true
  }
  trap 'runtime_cleanup; cleanup' EXIT

  mkdir -p local-data/workspace local-data/server local-data/stacks
  COMPOSE_PROJECT_NAME="$project" REMOTEE_HTTP_PORT="$port" \
  REMOTEE_LOCAL_APP_CONTAINER="$app_container" \
  REMOTEE_LOCAL_DOCKER_PROXY_CONTAINER="$proxy_container" \
  REMOTEE_LOCAL_OFFICE_PREVIEW_CONTAINER="$office_container" \
  REMOTEE_LOCAL_POSTGRES_CONTAINER="$postgres_container" \
  REMOTEE_LOCAL_NETWORK="$local_network" \
  REMOTEE_LOCAL_DOCKER_NETWORK="$docker_network" \
  REMOTEE_LOCAL_OFFICE_NETWORK="$office_network" \
  REMOTEE_LOCAL_APP_IMAGE="$app_image" \
  REMOTEE_LOCAL_DOCKER_PROXY_IMAGE="$proxy_image" \
  REMOTEE_LOCAL_OFFICE_PREVIEW_IMAGE="$office_image" \
  REMOTEE_DATABASE_PASSWORD="${generated_value:0:24}" \
  REMOTEE_SECURITY_SECRET="$generated_value" \
  REMOTEE_BOOTSTRAP_ADMIN_PASSWORD="${generated_value:0:24}" \
  REMOTEE_METRICS_TOKEN="${generated_value}${generated_value}" \
    docker compose -f docker-compose.local.yml up -d --build --remove-orphans

  APP_BASE_URL="http://127.0.0.1:$port" APP_CONTAINER="$app_container" \
    SMOKE_PASSWORD="${generated_value:0:24}" \
    DOCKER_PROXY_CONTAINER="$proxy_container" OFFICE_PREVIEW_CONTAINER="$office_container" POSTGRES_CONTAINER="$postgres_container" \
    test/smoke/cutover.sh
  APP_CONTAINER="$app_container" DOCKER_PROXY_CONTAINER="$proxy_container" OFFICE_PREVIEW_CONTAINER="$office_container" \
    test/smoke/docker_proxy.sh

  runtime_cleanup
  trap cleanup EXIT
fi

printf 'standalone check passed: copy=%s go=test/vet/build compose=all generator=stable\n' "$copy_root"
