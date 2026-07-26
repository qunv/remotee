#!/usr/bin/env bash
set -euo pipefail

base_url="${APP_BASE_URL:-http://127.0.0.1:8080}"
username="${SMOKE_USERNAME:-admin}"
password="${SMOKE_PASSWORD:-${SERVER_MANAGER_BOOTSTRAP_ADMIN_PASSWORD:?set SMOKE_PASSWORD or SERVER_MANAGER_BOOTSTRAP_ADMIN_PASSWORD}}"
container="${SMOKE_APP_CONTAINER:-server_manager_local_app}"
fixture="${SMOKE_SHARE_FILE:-share-e2e.txt}"
fixture_content="native sharing e2e"
cookie_jar="$(mktemp)"
temporary_prefix="/tmp/server-manager-sharing-smoke.$$"
cleanup() {
  rm -f "$cookie_jar" "${temporary_prefix}"-*
}
trap cleanup EXIT

post_json() {
  local path="$1"
  local payload="$2"
  curl --fail --silent --show-error \
    --cookie "$cookie_jar" --cookie-jar "$cookie_jar" \
    -H 'Accept: application/json' -H 'Content-Type: application/json' \
    --data "$payload" "${base_url}${path}"
}

docker exec "$container" sh -lc "printf '%s\\n' '$fixture_content' > '/home/ubuntu/Workspace/$fixture'"

post_json /api/auth/login "$(python3 -c 'import json,sys; print(json.dumps({"username":sys.argv[1],"password":sys.argv[2]}))' "$username" "$password")" \
  >"${temporary_prefix}-login.json"
post_json /api/security/reauth "$(python3 -c 'import json,sys; print(json.dumps({"password":sys.argv[1]}))' "$password")" \
  >"${temporary_prefix}-reauth.json"
post_json '/api/file-shares?volume=samba' "$(python3 -c 'import json,sys; print(json.dumps({"path":sys.argv[1],"expiresInHours":2,"accessScope":"public","recipientUserIds":[]}))' "$fixture")" \
  >"${temporary_prefix}-create.json"

token="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["token"])' "${temporary_prefix}-create.json")"
options="$(python3 -c 'import json,sys; print(json.dumps({"token":sys.argv[1],"maxDownloads":1,"allowUpload":False,"uploadOnly":False,"passwordProtected":True,"password":"open-sesame","title":"E2E Share","message":"Native Go sharing","accent":"#3d6df2","companyName":"Server Manager","logoUrl":""}))' "$token")"
curl --fail --silent --show-error \
  --cookie "$cookie_jar" --cookie-jar "$cookie_jar" \
  -X PUT -H 'Accept: application/json' -H 'Content-Type: application/json' \
  --data "$options" "${base_url}/api/drive/share-options" >/dev/null

status="$(curl --silent --show-error -o "${temporary_prefix}-page.html" -w '%{http_code}' "${base_url}/share/${token}")"
test "$status" = 200
grep -q 'PASSWORD PROTECTED' "${temporary_prefix}-page.html"

curl --silent --show-error -D "${temporary_prefix}-unlock.headers" -o /dev/null \
  --cookie "$cookie_jar" --cookie-jar "$cookie_jar" \
  -H 'Content-Type: application/x-www-form-urlencoded' --data 'password=open-sesame' \
  "${base_url}/share/${token}/unlock"
grep -q '^HTTP/.* 303' "${temporary_prefix}-unlock.headers"

curl --fail --silent --show-error \
  --cookie "$cookie_jar" --cookie-jar "$cookie_jar" \
  "${base_url}/share/${token}/download" -o "${temporary_prefix}-download.bin"
grep -q "$fixture_content" "${temporary_prefix}-download.bin"

second_status="$(curl --silent --show-error -o "${temporary_prefix}-second.json" -w '%{http_code}' \
  --cookie "$cookie_jar" --cookie-jar "$cookie_jar" \
  "${base_url}/share/${token}/download")"
test "$second_status" = 429

curl --fail --silent --show-error \
  --cookie "$cookie_jar" --cookie-jar "$cookie_jar" \
  -X DELETE "${base_url}/api/file-shares?token=${token}" >/dev/null
revoked_status="$(curl --silent --show-error -o "${temporary_prefix}-revoked.html" -w '%{http_code}' "${base_url}/share/${token}")"
test "$revoked_status" = 410

printf 'sharing smoke passed: token=%s second-download=%s revoked=%s\n' "$token" "$second_status" "$revoked_status"
