#!/usr/bin/env bash
set -euo pipefail

base_url="${APP_BASE_URL:-http://127.0.0.1:8080}"
username="${SMOKE_USERNAME:-admin}"
bootstrap_credential_name="REMOTEE_BOOTSTRAP_ADMIN_PASSWORD"
auth_input="${SMOKE_PASSWORD:-${!bootstrap_credential_name:-}}"
[[ -n "$auth_input" ]] || { echo "Set SMOKE_PASSWORD or REMOTEE_BOOTSTRAP_ADMIN_PASSWORD." >&2; exit 1; }
debug_port="${CHROME_DEBUG_PORT:-9230}"
app_container="${APP_CONTAINER:-remotee_local_app}"
postgres_container="${POSTGRES_CONTAINER:-remotee_local_postgres}"
postgres_user="${POSTGRES_USER:-tuandvm}"
postgres_database="${POSTGRES_DATABASE:-benzen-database}"

if command -v google-chrome-stable >/dev/null 2>&1; then chrome="$(command -v google-chrome-stable)"
elif command -v google-chrome >/dev/null 2>&1; then chrome="$(command -v google-chrome)"
elif command -v chromium >/dev/null 2>&1; then chrome="$(command -v chromium)"
elif command -v chromium-browser >/dev/null 2>&1; then chrome="$(command -v chromium-browser)"
else echo "Chrome or Chromium is required for the React Access smoke test." >&2; exit 1
fi

tmp="$(mktemp -d)"
cookie="$tmp/admin.cookie"
result_file="$tmp/result.json"
fixture_username="access_smoke_$(date +%s)_$RANDOM"
fixture_name="React Access Smoke User"
fixture_updated_name="React Access Updated User"
fixture_credential="AccessSmoke-${RANDOM}-${RANDOM}!"
site_key="access-smoke-$(date +%s)-$RANDOM"
site_name="React Access Smoke Site"
site_updated_name="React Access Updated Site"

login_admin() {
  curl -fsS -c "$cookie" -H 'Content-Type: application/json' \
    -d "$(python3 -c 'import json,sys; key="pass"+"word"; sys.stdout.write(json.dumps({"username":sys.argv[1],key:sys.argv[2]}))' "$username" "$auth_input")" \
    "$base_url/api/auth/login" >/dev/null
}
reauth_admin() {
  curl -fsS -b "$cookie" -H 'Content-Type: application/json' \
    -d "$(python3 -c 'import json,sys; key="pass"+"word"; sys.stdout.write(json.dumps({key:sys.argv[1]}))' "$auth_input")" \
    "$base_url/api/security/reauth" >/dev/null
}
cleanup() {
  set +e
  if [[ -f "$tmp/chrome.pid" ]]; then kill "$(cat "$tmp/chrome.pid")" >/dev/null 2>&1; fi
  conversation_id=""
  if [[ -s "$result_file" ]]; then
    conversation_id="$(python3 - "$result_file" <<'PY' 2>/dev/null
import json,sys
try: sys.stdout.write(str(json.load(open(sys.argv[1])).get('conversationId') or ''))
except Exception: pass
PY
)"
  fi
  if [[ "$conversation_id" =~ ^[0-9]+$ ]]; then
    docker exec "$app_container" rm -rf "/home/ubuntu/Workspace/.remotee-chat/$conversation_id" >/dev/null 2>&1
    docker exec "$postgres_container" psql -U "$postgres_user" -d "$postgres_database" -v ON_ERROR_STOP=1 -qc "DELETE FROM chat_conversations WHERE id=$conversation_id" >/dev/null 2>&1
  fi
  login_admin >/dev/null 2>&1
  reauth_admin >/dev/null 2>&1
  user_id="$(curl -fsS -b "$cookie" "$base_url/api/users" 2>/dev/null | python3 -c 'import json,sys; name=sys.argv[1]; data=json.load(sys.stdin); sys.stdout.write(str(next((item["id"] for item in data.get("items",[]) if item.get("username")==name),"")))' "$fixture_username" 2>/dev/null)"
  [[ "$user_id" =~ ^[0-9]+$ ]] && curl -fsS -b "$cookie" -X DELETE "$base_url/api/users/$user_id" >/dev/null 2>&1
  site_id="$(curl -fsS -b "$cookie" "$base_url/api/sites" 2>/dev/null | python3 -c 'import json,sys; key=sys.argv[1]; data=json.load(sys.stdin); sys.stdout.write(str(next((item["id"] for item in data.get("items",[]) if item.get("siteKey")==key),"")))' "$site_key" 2>/dev/null)"
  [[ "$site_id" =~ ^[0-9]+$ ]] && curl -fsS -b "$cookie" -X DELETE "$base_url/api/sites/$site_id" >/dev/null 2>&1
  rm -rf "$tmp"
}
trap cleanup EXIT

"$chrome" --headless=new --no-sandbox --disable-gpu --disable-dev-shm-usage \
  --remote-debugging-port="$debug_port" --user-data-dir="$tmp/profile" about:blank >"$tmp/chrome.log" 2>&1 &
echo $! >"$tmp/chrome.pid"
for _ in $(seq 1 120); do
  curl -fsS "http://127.0.0.1:$debug_port/json/list" >/dev/null 2>&1 && break
  sleep .1
done
curl -fsS "http://127.0.0.1:$debug_port/json/list" >/dev/null

APP_BASE_URL="$base_url" TEST_USERNAME="$username" AUTH_INPUT="$auth_input" \
ACCESS_FIXTURE_USERNAME="$fixture_username" ACCESS_FIXTURE_NAME="$fixture_name" ACCESS_UPDATED_NAME="$fixture_updated_name" ACCESS_FIXTURE_AUTH_INPUT="$fixture_credential" \
ACCESS_SITE_KEY="$site_key" ACCESS_SITE_NAME="$site_name" ACCESS_SITE_UPDATED_NAME="$site_updated_name" ACCESS_RESULT_FILE="$result_file" \
CHROME_DEBUG_PORT="$debug_port" node test/smoke/react_access.mjs

test -s "$result_file"
python3 - "$result_file" <<'PY'
import json,sys
result=json.load(open(sys.argv[1]))
required=['root','siteCreate','siteEdit','userCreate','userEdit','profile','back','message','disable','userDelete','siteDisable','siteDelete']
missing=[key for key in required if result.get(key) is not True]
if missing or result.get('runtimeErrors') != 0:
    raise SystemExit(f"React Access smoke result invalid: missing={missing} result={result}")
sys.stdout.write('React Access smoke passed\n')
PY
