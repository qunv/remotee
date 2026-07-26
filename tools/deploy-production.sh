#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat >&2 <<'EOF'
Usage: SERVER_MANAGER_DEPLOY_CONFIRM=DEPLOY ./tools/deploy-production.sh <release-manifest.json>
EOF
  exit 2
}
[[ $# -eq 1 ]] || usage
[[ "${SERVER_MANAGER_DEPLOY_CONFIRM:-}" == DEPLOY ]] || {
  echo "Refusing deployment: set SERVER_MANAGER_DEPLOY_CONFIRM=DEPLOY" >&2
  exit 1
}
project_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
manifest="$(realpath "$1")"
[[ -f "$manifest" ]] || { echo "Release manifest not found: $manifest" >&2; exit 1; }
manifest_dir="$(dirname "$manifest")"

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
app_image="${SERVER_MANAGER_APP_IMAGE:-$(read_manifest images.app.registryDigest 2>/dev/null || true)}"
proxy_image="${SERVER_MANAGER_DOCKER_PROXY_IMAGE:-$(read_manifest images.dockerProxy.registryDigest 2>/dev/null || true)}"
office_image="${SERVER_MANAGER_OFFICE_PREVIEW_IMAGE:-$(read_manifest images.officePreview.registryDigest 2>/dev/null || true)}"
legacy_image="${SERVER_MANAGER_LEGACY_IMAGE:-$(read_manifest images.legacyRollback.registryDigest 2>/dev/null || true)}"
export SERVER_MANAGER_APP_IMAGE="$app_image"
export SERVER_MANAGER_DOCKER_PROXY_IMAGE="$proxy_image"
export SERVER_MANAGER_OFFICE_PREVIEW_IMAGE="$office_image"
export SERVER_MANAGER_LEGACY_IMAGE="$legacy_image"

./tools/production-preflight.sh "$manifest"

timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
backup_root="${SERVER_MANAGER_BACKUP_ROOT:?set SERVER_MANAGER_BACKUP_ROOT}"
backup_dir="$backup_root/predeploy-$timestamp-$runtime_commit"
workspace_root="${SERVER_MANAGER_WORKSPACE_ROOT:-/home/ubuntu/Workspace}"
export SERVER_MANAGER_WORKSPACE_ROOT="$workspace_root"
./tools/backup-server-manager.sh "$backup_dir"

compose=(docker compose --project-directory "$project_root" -f "$release_compose")
if [[ "${SERVER_MANAGER_ALLOW_LOCAL_RELEASE_IMAGES:-false}" != true ]]; then
  "${compose[@]}" pull
fi
"${compose[@]}" run --rm --no-deps app ./remotee-migrate
"${compose[@]}" up -d --no-build --remove-orphans
./tools/verify-production.sh "$manifest"

evidence_root="${SERVER_MANAGER_RELEASE_EVIDENCE_ROOT:-./release-evidence}"
evidence_dir="$evidence_root/$timestamp-$runtime_commit"
umask 077
mkdir -p "$evidence_dir"
cp "$manifest" "$evidence_dir/release.json"
cp "$release_compose" "$evidence_dir/docker-compose.release.yml"
cp "$manifest_dir/checksums.sha256" "$evidence_dir/release-checksums.sha256"
cp "$backup_dir/checksums.sha256" "$evidence_dir/backup-checksums.sha256"
curl --fail --silent --show-error "$SERVER_MANAGER_PRODUCTION_URL/healthz" >"$evidence_dir/health.json"
docker image inspect "$app_image" >"$evidence_dir/app-image-inspect.json"
docker image inspect "$proxy_image" >"$evidence_dir/docker-proxy-image-inspect.json"
docker image inspect "$office_image" >"$evidence_dir/office-preview-image-inspect.json"
python3 - "$evidence_dir/deployment.json" "$timestamp" "$runtime_commit" "$backup_dir" "$SERVER_MANAGER_PRODUCTION_URL" <<'PY'
import json,os,sys
path,timestamp,commit,backup,url=sys.argv[1:]
value={
    "formatVersion": 1,
    "deployedAt": timestamp,
    "runtimeCommit": commit,
    "backupDirectory": backup,
    "productionUrl": url,
    "verification": "passed",
}
with open(path,"w",encoding="utf-8") as output:
    json.dump(value,output,indent=2,sort_keys=True)
    output.write("\n")
os.chmod(path,0o600)
PY
(
  cd "$evidence_dir"
  sha256sum release.json docker-compose.release.yml release-checksums.sha256 \
    backup-checksums.sha256 health.json app-image-inspect.json \
    docker-proxy-image-inspect.json office-preview-image-inspect.json deployment.json >checksums.sha256
  chmod 600 checksums.sha256
)
printf 'production deployment passed: runtime=%s backup=%s evidence=%s\n' \
  "$runtime_commit" "$backup_dir" "$evidence_dir"
