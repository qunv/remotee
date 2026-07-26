#!/usr/bin/env bash
set -euo pipefail

base_url="${APP_BASE_URL:-http://127.0.0.1:8080}"
username="${SMOKE_USERNAME:-admin}"
password="${SMOKE_PASSWORD:-${SERVER_MANAGER_BOOTSTRAP_ADMIN_PASSWORD:?set SMOKE_PASSWORD or SERVER_MANAGER_BOOTSTRAP_ADMIN_PASSWORD}}"
container="${SMOKE_APP_CONTAINER:-server_manager_local_app}"
cookie_jar="$(mktemp)"
temporary="$(mktemp -d)"
fake_user="missing-rate-user-$$"
cleanup() {
  rm -rf "$cookie_jar" "$temporary"
}
trap cleanup EXIT

login_payload="$(python3 -c 'import json,sys; print(json.dumps({"username":sys.argv[1],"password":"wrong"}))' "$fake_user")"
for _ in $(seq 1 10); do
  status="$(curl -sS -o "$temporary/login-wrong.json" -w '%{http_code}' -H 'Content-Type: application/json' -d "$login_payload" "$base_url/api/auth/login")"
  test "$status" = 401
done
status="$(curl -sS -D "$temporary/login-limited.headers" -o "$temporary/login-limited.json" -w '%{http_code}' -H 'Content-Type: application/json' -d "$login_payload" "$base_url/api/auth/login")"
test "$status" = 429
grep -qi '^retry-after:' "$temporary/login-limited.headers"
python3 -c 'import json,sys; assert json.load(open(sys.argv[1]))["code"]=="rate_limited"' "$temporary/login-limited.json"

curl -fsS -c "$cookie_jar" -b "$cookie_jar" -H 'Content-Type: application/json' \
  -d "$(python3 -c 'import json,sys; print(json.dumps({"username":sys.argv[1],"password":sys.argv[2]}))' "$username" "$password")" \
  "$base_url/api/auth/login" >/dev/null
curl -fsS -c "$cookie_jar" -b "$cookie_jar" -H 'Content-Type: application/json' \
  -d "$(python3 -c 'import json,sys; print(json.dumps({"password":sys.argv[1]}))' "$password")" \
  "$base_url/api/security/reauth" >/dev/null

docker exec "$container" sh -lc 'mkdir -p /home/ubuntu/Workspace/incoming'
expires="$(date -u -d '+2 hours' +%Y-%m-%dT%H:%M:%SZ)"
request_payload="$(python3 - <<'PY' "$expires"
import json,sys
print(json.dumps({
 "destinationPath":"incoming","title":"Rate limit request","description":"security smoke",
 "allowedExtensions":"txt","maxFileSize":1024,"maxTotalSize":4096,"maxFiles":1,
 "requireSender":False,"expiresAt":sys.argv[1],"accent":"#3d6df2","companyName":"Server Manager",
 "logoUrl":"","password":"correct-secret"
}))
PY
)"
created="$(curl -fsS -c "$cookie_jar" -b "$cookie_jar" -H 'Content-Type: application/json' -d "$request_payload" "$base_url/api/drive/file-requests")"
token="$(printf '%s' "$created" | python3 -c 'import json,sys; print(json.load(sys.stdin)["token"])')"
printf 'tiny\n' >"$temporary/tiny.txt"
for _ in $(seq 1 10); do
  upload_status="$(curl -sS -o "$temporary/request-wrong.json" -w '%{http_code}' -F 'password=wrong' -F "files=@$temporary/tiny.txt" "$base_url/request/$token/upload")"
  test "$upload_status" = 403
done
upload_status="$(curl -sS -D "$temporary/request-limited.headers" -o "$temporary/request-limited.json" -w '%{http_code}' -F 'password=wrong' -F "files=@$temporary/tiny.txt" "$base_url/request/$token/upload")"
test "$upload_status" = 429
grep -qi '^retry-after:' "$temporary/request-limited.headers"
python3 -c 'import json,sys; assert json.load(open(sys.argv[1]))["code"]=="rate_limited"' "$temporary/request-limited.json"

curl -fsS -c "$cookie_jar" -b "$cookie_jar" -X DELETE "$base_url/api/drive/file-requests?token=$token" >/dev/null
printf 'rate limit smoke passed: login=429 file-request=429 retry-after=yes\n'
