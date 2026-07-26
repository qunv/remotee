#!/usr/bin/env bash
set -euo pipefail

base_url="${APP_BASE_URL:-http://127.0.0.1:8080}"
username="${SMOKE_USERNAME:-admin}"
password="${SMOKE_PASSWORD:-${SERVER_MANAGER_BOOTSTRAP_ADMIN_PASSWORD:?set SMOKE_PASSWORD or SERVER_MANAGER_BOOTSTRAP_ADMIN_PASSWORD}}"
text_path="${SMOKE_TEXT_PATH:-}"
legacy_mode="${SMOKE_LEGACY:-false}"
cookie_jar="$(mktemp)"
trap 'rm -f "$cookie_jar"' EXIT

step() {
  printf 'smoke: %s\n' "$1"
}

request_json() {
  local path="$1"
  curl --fail --silent --show-error \
    --cookie "$cookie_jar" --cookie-jar "$cookie_jar" \
    -H 'Accept: application/json' \
    "${base_url}${path}"
}

post_json() {
  local path="$1"
  local payload="$2"
  curl --fail --silent --show-error \
    --cookie "$cookie_jar" --cookie-jar "$cookie_jar" \
    -H 'Accept: application/json' -H 'Content-Type: application/json' \
    --data "$payload" "${base_url}${path}"
}

assert_json_keys() {
  local payload="$1"
  shift
  printf '%s' "$payload" | python3 -c '
import json
import sys

value = json.load(sys.stdin)
for dotted in sys.argv[1:]:
    current = value
    for part in dotted.split("."):
        if not isinstance(current, dict) or part not in current:
            raise SystemExit(f"missing JSON key: {dotted}")
        current = current[part]
' "$@"
}

readiness_path="/readyz"
if [[ "$legacy_mode" == "true" ]]; then
  readiness_path="/"
fi
for _ in $(seq 1 60); do
  if curl --fail --silent "${base_url}${readiness_path}" >/dev/null; then
    break
  fi
  sleep 1
done
step readiness
if [[ "$legacy_mode" == "true" ]]; then
  curl --fail --silent --show-error "${base_url}/" >/dev/null
else
  curl --fail --silent --show-error "${base_url}/readyz" >/dev/null
fi

step login
login_payload="$(post_json /api/auth/login "$(python3 -c 'import json,sys; print(json.dumps({"username":sys.argv[1],"password":sys.argv[2]}))' "$username" "$password")")"
assert_json_keys "$login_payload" user.id user.username newDevice

step auth
me_payload="$(request_json /api/auth/me)"
assert_json_keys "$me_payload" user.id user.role

step settings
settings_payload="$(request_json /api/settings)"
assert_json_keys "$settings_payload" preferences.themeMode hasUserPreferences

step metrics
metrics_payload="$(request_json /api/system/metrics)"
assert_json_keys "$metrics_payload" cpu.usagePercent memory.usagePercent disk.loadPercent network.interfaces
history_payload="$(request_json /api/system/metrics/history)"
assert_json_keys "$history_payload" windowSeconds items

if [[ "$legacy_mode" != "true" ]]; then
  step operations
  operations_payload="$(request_json /api/system/operations)"
  assert_json_keys "$operations_payload" build.version build.commit process.requestsTotal database.maxConnections database.totalConnections
fi

step docker-native
dashboard_payload="$(request_json /api/dashboard)"
assert_json_keys "$dashboard_payload" docker.available docker.readOnly
containers_payload="$(request_json /api/docker/containers)"
assert_json_keys "$containers_payload" readOnly canOperate items
images_payload="$(request_json /api/docker/images)"
assert_json_keys "$images_payload" readOnly canOperate items

step chat
chat_users_payload="$(request_json /api/chat/users)"
assert_json_keys "$chat_users_payload" users
friends_payload="$(request_json /api/chat/friends)"
assert_json_keys "$friends_payload" friends incomingRequests acceptedNotifications unreadCount
conversations_payload="$(request_json /api/chat/conversations)"
assert_json_keys "$conversations_payload" conversations unreadCount

step files-native
volumes_payload="$(request_json /api/storage/volumes)"
assert_json_keys "$volumes_payload" items
index_payload="$(request_json /api/files/index/status)"
assert_json_keys "$index_payload" volume status scannedEntries
files_payload="$(request_json '/api/files?volume=samba&path=&limit=50')"
assert_json_keys "$files_payload" root volume path items source

if [[ -n "$text_path" ]]; then
  step text-native
  encoded_path="$(python3 -c 'import sys,urllib.parse; print(urllib.parse.quote(sys.argv[1], safe=""))' "$text_path")"
  text_payload="$(request_json "/api/files/text?volume=samba&path=${encoded_path}")"
  assert_json_keys "$text_payload" path name content size modifiedAt revision canModify maxBytes
fi

step stacks-native
stacks_payload="$(request_json /api/docker/stacks)"
assert_json_keys "$stacks_payload" readOnly canOperate composeAvailable

step logout
curl --fail --silent --show-error \
  --cookie "$cookie_jar" --cookie-jar "$cookie_jar" \
  -X POST "${base_url}/api/auth/logout" >/dev/null

if [[ "$legacy_mode" == "true" ]]; then
  echo "Legacy rollback smoke test passed: ${base_url}"
else
  echo "Go-only smoke test passed: ${base_url}"
fi
