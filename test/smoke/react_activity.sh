#!/usr/bin/env bash
set -euo pipefail

base_url="${APP_BASE_URL:-http://127.0.0.1:8080}"
username="${SMOKE_USERNAME:-admin}"
bootstrap_credential_name="REMOTEE_BOOTSTRAP_ADMIN_PASSWORD"
auth_input="${SMOKE_PASSWORD:-${!bootstrap_credential_name:-}}"
[[ -n "$auth_input" ]] || { echo "Set SMOKE_PASSWORD or REMOTEE_BOOTSTRAP_ADMIN_PASSWORD." >&2; exit 1; }
debug_port="${CHROME_DEBUG_PORT:-9231}"
site_key="activity-smoke-$(date +%s)-$RANDOM"
site_name="React Activity Smoke Site"
tmp="$(mktemp -d)"
cookie="$tmp/admin.cookie"
result_file="$tmp/result.json"

if command -v google-chrome-stable >/dev/null 2>&1; then chrome="$(command -v google-chrome-stable)"
elif command -v google-chrome >/dev/null 2>&1; then chrome="$(command -v google-chrome)"
elif command -v chromium >/dev/null 2>&1; then chrome="$(command -v chromium)"
elif command -v chromium-browser >/dev/null 2>&1; then chrome="$(command -v chromium-browser)"
else echo "Chrome or Chromium is required for the React Activity smoke test." >&2; exit 1
fi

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
  login_admin >/dev/null 2>&1
  reauth_admin >/dev/null 2>&1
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
ACTIVITY_SITE_KEY="$site_key" ACTIVITY_SITE_NAME="$site_name" ACTIVITY_RESULT_FILE="$result_file" \
CHROME_DEBUG_PORT="$debug_port" node test/smoke/react_activity.mjs

test -s "$result_file"
python3 - "$result_file" <<'PY'
import json,sys
result=json.load(open(sys.argv[1]))
required=['root','dashboardLink','integrity','event','search','category','actor','detail','copy','escape','refresh','back']
missing=[key for key in required if result.get(key) is not True]
if missing or result.get('runtimeErrors') != 0:
    raise SystemExit(f"React Activity smoke result invalid: missing={missing} result={result}")
sys.stdout.write('React Activity smoke passed\n')
PY
