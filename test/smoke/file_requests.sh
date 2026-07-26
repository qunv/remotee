#!/usr/bin/env bash
set -euo pipefail

base_url="${APP_BASE_URL:-http://127.0.0.1:8080}"
username="${SMOKE_USERNAME:-admin}"
password="${SMOKE_PASSWORD:-${SERVER_MANAGER_BOOTSTRAP_ADMIN_PASSWORD:?set SMOKE_PASSWORD or SERVER_MANAGER_BOOTSTRAP_ADMIN_PASSWORD}}"
container="${SMOKE_APP_CONTAINER:-server_manager_local_app}"
cookie_jar="$(mktemp)"
temporary="$(mktemp -d)"
trap 'rm -rf "$cookie_jar" "$temporary"' EXIT

fixture="request-e2e.txt"
docker exec "$container" sh -lc "mkdir -p /home/ubuntu/Workspace/incoming && rm -f /home/ubuntu/Workspace/incoming/$fixture"
printf 'file request native e2e\n' >"$temporary/$fixture"

curl -fsS -c "$cookie_jar" -b "$cookie_jar" -H 'Content-Type: application/json' \
  -d "$(python3 -c 'import json,sys; print(json.dumps({"username":sys.argv[1],"password":sys.argv[2]}))' "$username" "$password")" \
  "$base_url/api/auth/login" >/dev/null
curl -fsS -c "$cookie_jar" -b "$cookie_jar" -H 'Content-Type: application/json' \
  -d "$(python3 -c 'import json,sys; print(json.dumps({"password":sys.argv[1]}))' "$password")" \
  "$base_url/api/security/reauth" >/dev/null

expires="$(date -u -d '+2 hours' +%Y-%m-%dT%H:%M:%SZ)"
payload="$(python3 - <<'PY' "$expires"
import json,sys
print(json.dumps({
 "destinationPath":"incoming","title":"Request E2E","description":"Upload one text file",
 "allowedExtensions":"txt","maxFileSize":1048576,"maxTotalSize":2097152,"maxFiles":2,
 "requireSender":True,"expiresAt":sys.argv[1],"accent":"#3d6df2","companyName":"Server Manager",
 "logoUrl":"","password":"request-secret"
}))
PY
)"
created="$(curl -fsS -c "$cookie_jar" -b "$cookie_jar" -H 'Content-Type: application/json' -d "$payload" "$base_url/api/drive/file-requests")"
token="$(printf '%s' "$created" | python3 -c 'import json,sys; print(json.load(sys.stdin)["token"])')"

page_status="$(curl -sS -o "$temporary/page.html" -w '%{http_code}' "$base_url/request/$token")"
test "$page_status" = 200
grep -q 'Request E2E' "$temporary/page.html"

wrong_status="$(curl -sS -o "$temporary/wrong.json" -w '%{http_code}' \
  -F 'password=wrong' -F 'senderName=Tester' -F 'senderEmail=tester@example.test' \
  -F "files=@$temporary/$fixture" "$base_url/request/$token/upload")"
test "$wrong_status" = 403

upload_status="$(curl -sS -o "$temporary/success.html" -w '%{http_code}' \
  -F 'password=request-secret' -F 'senderName=Tester' -F 'senderEmail=tester@example.test' \
  -F "files=@$temporary/$fixture" "$base_url/request/$token/upload")"
test "$upload_status" = 200
grep -q 'Đã gửi file thành công' "$temporary/success.html"
docker exec "$container" sh -lc "grep -q 'file request native e2e' /home/ubuntu/Workspace/incoming/$fixture"

items="$(curl -fsS -c "$cookie_jar" -b "$cookie_jar" "$base_url/api/drive/file-requests")"
printf '%s' "$items" | python3 -c 'import json,sys; d=json.load(sys.stdin); x=next(i for i in d["items"] if i["token"]==sys.argv[1]); assert x["submissionCount"]==1 and x["receivedBytes"]>0' "$token"

curl -fsS -c "$cookie_jar" -b "$cookie_jar" -X DELETE "$base_url/api/drive/file-requests?token=$token" >/dev/null
deactivated_status="$(curl -sS -o "$temporary/deactivated.json" -w '%{http_code}' "$base_url/request/$token")"
test "$deactivated_status" = 404

printf 'file request smoke passed: token=%s wrong=%s upload=%s deactivated=%s\n' \
  "$token" "$wrong_status" "$upload_status" "$deactivated_status"
