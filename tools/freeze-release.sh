#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat >&2 <<'EOF'
Usage: ./tools/freeze-release.sh <runtime-revision> [output-directory]

Environment overrides:
  REMOTEE_RUNTIME_COMMIT
  REMOTEE_VALIDATION_COMMIT
  REMOTEE_RELEASE_ID
  SERVER_MANAGER_APP_SOURCE_IMAGE
  SERVER_MANAGER_DOCKER_PROXY_SOURCE_IMAGE
  SERVER_MANAGER_OFFICE_PREVIEW_SOURCE_IMAGE
  SERVER_MANAGER_LEGACY_SOURCE_IMAGE
  SERVER_MANAGER_REGISTRY

Outside a Git checkout, set REMOTEE_RUNTIME_COMMIT to the full 40-character SHA.
When SERVER_MANAGER_REGISTRY is set, images are pushed and registry digest
references are written to the release manifest. Otherwise the manifest records
local image IDs and is marked not deployable to another host.
EOF
  exit 2
}

[[ $# -ge 1 && $# -le 2 ]] || usage
runtime_revision="$1"
full_commit="${REMOTEE_RUNTIME_COMMIT:-}"
if [[ -z "$full_commit" ]]; then
  if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    full_commit="$(git rev-parse --verify "${runtime_revision}^{commit}")"
  elif [[ "$runtime_revision" =~ ^[0-9a-fA-F]{40}$ ]]; then
    full_commit="${runtime_revision,,}"
  else
    echo "Cannot resolve runtime revision outside Git; set REMOTEE_RUNTIME_COMMIT" >&2
    exit 1
  fi
fi
if [[ ! "$full_commit" =~ ^[0-9a-fA-F]{40}$ ]]; then
  echo "REMOTEE_RUNTIME_COMMIT must be a full 40-character Git SHA" >&2
  exit 1
fi
full_commit="${full_commit,,}"

short_commit="${REMOTEE_RELEASE_ID:-${full_commit:0:7}}"
if [[ ! "$short_commit" =~ ^[A-Za-z0-9._-]{7,64}$ ]]; then
  echo "REMOTEE_RELEASE_ID must contain 7-64 safe tag characters" >&2
  exit 1
fi

validation_commit="${REMOTEE_VALIDATION_COMMIT:-}"
if [[ -z "$validation_commit" ]]; then
  if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    validation_commit="$(git rev-parse --verify HEAD)"
  else
    validation_commit="$full_commit"
  fi
fi
if [[ ! "$validation_commit" =~ ^[0-9a-fA-F]{40}$ ]]; then
  echo "REMOTEE_VALIDATION_COMMIT must be a full 40-character Git SHA" >&2
  exit 1
fi
validation_commit="${validation_commit,,}"
output_dir="${2:-releases/$short_commit}"
app_source="${SERVER_MANAGER_APP_SOURCE_IMAGE:-server-manager-remotee:local}"
proxy_source="${SERVER_MANAGER_DOCKER_PROXY_SOURCE_IMAGE:-server-manager-docker-proxy:local}"
office_source="${SERVER_MANAGER_OFFICE_PREVIEW_SOURCE_IMAGE:-server-manager-office-preview:local}"
legacy_source="${SERVER_MANAGER_LEGACY_SOURCE_IMAGE:-server-manager-legacy:rollback-$short_commit}"
registry="${SERVER_MANAGER_REGISTRY:-}"

for image in "$app_source" "$proxy_source" "$office_source" "$legacy_source"; do
  docker image inspect "$image" >/dev/null
 done

verify_label_commit() {
  local image="$1"
  local actual
  actual="$(docker image inspect "$image" --format '{{index .Config.Labels "org.opencontainers.image.revision"}}')"
  if [[ ${#actual} -lt 7 || "$full_commit" != "$actual"* ]]; then
    echo "Image revision mismatch: image=$image expected=$full_commit actual=${actual:-missing}" >&2
    exit 1
  fi
}
verify_label_commit "$app_source"
verify_label_commit "$proxy_source"
verify_label_commit "$office_source"

local_app="server-manager-remotee:release-$short_commit"
local_proxy="server-manager-docker-proxy:release-$short_commit"
local_office="server-manager-office-preview:release-$short_commit"
local_legacy="server-manager-legacy:rollback-$short_commit"
docker tag "$app_source" "$local_app"
docker tag "$proxy_source" "$local_proxy"
docker tag "$office_source" "$local_office"
if [[ "$legacy_source" != "$local_legacy" ]]; then
  docker tag "$legacy_source" "$local_legacy"
fi

if [[ -e "$output_dir" ]] && find "$output_dir" -mindepth 1 -maxdepth 1 -print -quit | grep -q .; then
  echo "Release directory must be empty: $output_dir" >&2
  exit 1
fi
umask 077
mkdir -p "$output_dir"
cp docker-compose.yml "$output_dir/docker-compose.yml"
cp docker-compose.release.yml "$output_dir/docker-compose.release.yml"

registry_app=""
registry_proxy=""
registry_office=""
registry_legacy=""
deployable=false
if [[ -n "$registry" ]]; then
  registry="${registry%/}"
  app_repo="$registry/server-manager-remotee"
  proxy_repo="$registry/server-manager-docker-proxy"
  office_repo="$registry/server-manager-office-preview"
  legacy_repo="$registry/server-manager-legacy"
  app_tag="$app_repo:$short_commit"
  proxy_tag="$proxy_repo:$short_commit"
  office_tag="$office_repo:$short_commit"
  legacy_tag="$legacy_repo:rollback-$short_commit"
  docker tag "$local_app" "$app_tag"
  docker tag "$local_proxy" "$proxy_tag"
  docker tag "$local_office" "$office_tag"
  docker tag "$local_legacy" "$legacy_tag"
  docker push "$app_tag"
  docker push "$proxy_tag"
  docker push "$office_tag"
  docker push "$legacy_tag"
  registry_app="$(docker image inspect "$app_tag" --format '{{range .RepoDigests}}{{println .}}{{end}}' | awk -v repo="$app_repo@" 'index($0,repo)==1{print; exit}')"
  registry_proxy="$(docker image inspect "$proxy_tag" --format '{{range .RepoDigests}}{{println .}}{{end}}' | awk -v repo="$proxy_repo@" 'index($0,repo)==1{print; exit}')"
  registry_office="$(docker image inspect "$office_tag" --format '{{range .RepoDigests}}{{println .}}{{end}}' | awk -v repo="$office_repo@" 'index($0,repo)==1{print; exit}')"
  registry_legacy="$(docker image inspect "$legacy_tag" --format '{{range .RepoDigests}}{{println .}}{{end}}' | awk -v repo="$legacy_repo@" 'index($0,repo)==1{print; exit}')"
  for reference in "$registry_app" "$registry_proxy" "$registry_office" "$registry_legacy"; do
    [[ "$reference" == *@sha256:* ]] || {
      echo "Registry did not return an immutable digest reference" >&2
      exit 1
    }
  done
  deployable=true
fi

created_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
python3 - "$output_dir/release.json" \
  "$created_at" "$runtime_revision" "$full_commit" "$short_commit" "$validation_commit" "$deployable" \
  "$local_app" "$local_proxy" "$local_office" "$local_legacy" "$registry_app" "$registry_proxy" "$registry_office" "$registry_legacy" <<'PY'
import json
import os
import subprocess
import sys

(
    path,
    created_at,
    runtime_revision,
    full_commit,
    short_commit,
    validation_commit,
    deployable,
    local_app,
    local_proxy,
    local_office,
    local_legacy,
    registry_app,
    registry_proxy,
    registry_office,
    registry_legacy,
) = sys.argv[1:]

def inspect(reference):
    raw = subprocess.check_output(["docker", "image", "inspect", reference], text=True)
    value = json.loads(raw)[0]
    labels = value.get("Config", {}).get("Labels") or {}
    return {
        "localReference": reference,
        "localImageId": value["Id"],
        "created": value["Created"],
        "sizeBytes": value["Size"],
        "ociLabels": labels,
    }

images = {
    "app": inspect(local_app),
    "dockerProxy": inspect(local_proxy),
    "officePreview": inspect(local_office),
    "legacyRollback": inspect(local_legacy),
}
images["app"]["registryDigest"] = registry_app or None
images["dockerProxy"]["registryDigest"] = registry_proxy or None
images["officePreview"]["registryDigest"] = registry_office or None
images["legacyRollback"]["registryDigest"] = registry_legacy or None
manifest = {
    "formatVersion": 2,
    "createdAt": created_at,
    "runtimeRevision": runtime_revision,
    "runtimeCommit": full_commit,
    "runtimeShortCommit": short_commit,
    "validationCommit": validation_commit,
    "deployableToAnotherHost": deployable == "true",
    "images": images,
    "compose": {
        "sourceSnapshot": "docker-compose.yml",
        "releaseFile": "docker-compose.release.yml",
        "releaseFileIsStandalone": True,
    },
    "requiredValidation": [
        "production preflight",
        "pre-deployment backup",
        "migration",
        "health and metadata verification",
        "production observation window",
    ],
}
with open(path, "w", encoding="utf-8") as output:
    json.dump(manifest, output, indent=2, sort_keys=True)
    output.write("\n")
os.chmod(path, 0o600)
PY

(
  cd "$output_dir"
  sha256sum release.json docker-compose.yml docker-compose.release.yml >checksums.sha256
  chmod 600 checksums.sha256
)
printf 'release frozen: directory=%s runtime=%s deployable=%s\n' "$output_dir" "$full_commit" "$deployable"
