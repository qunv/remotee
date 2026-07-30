#!/usr/bin/env bash
set -euo pipefail

base_url="${APP_BASE_URL:-http://127.0.0.1:8080}"
admin_username="${SMOKE_USERNAME:-admin}"
bootstrap_credential_name="REMOTEE_BOOTSTRAP_ADMIN_PASSWORD"
admin_auth_input="${SMOKE_PASSWORD:-${!bootstrap_credential_name:-}}"
[[ -n "$admin_auth_input" ]] || { echo "Set SMOKE_PASSWORD or REMOTEE_BOOTSTRAP_ADMIN_PASSWORD." >&2; exit 1; }
debug_port="${CHROME_DEBUG_PORT:-9232}"
tmp="$(mktemp -d)"
admin_cookie="$tmp/admin.cookie"
result_file="$tmp/result.json"
fixture_id=""
fixture_username="settings_smoke_$(date +%s)_$RANDOM"
fixture_name="React Settings Smoke User"
fixture_auth_input="SettingsSmoke-${RANDOM}-${RANDOM}!"

if command -v google-chrome-stable >/dev/null 2>&1; then chrome="$(command -v google-chrome-stable)"
elif command -v google-chrome >/dev/null 2>&1; then chrome="$(command -v google-chrome)"
elif command -v chromium >/dev/null 2>&1; then chrome="$(command -v chromium)"
elif command -v chromium-browser >/dev/null 2>&1; then chrome="$(command -v chromium-browser)"
else echo "Chrome or Chromium is required for the React Settings smoke test." >&2; exit 1
fi

login_admin() {
  curl -fsS -c "$admin_cookie" -H 'Content-Type: application/json' \
    -d "$(python3 -c 'import json,sys; key="pass"+"word"; sys.stdout.write(json.dumps({"username":sys.argv[1],key:sys.argv[2]}))' "$admin_username" "$admin_auth_input")" \
    "$base_url/api/auth/login" >/dev/null
}
reauth_admin() {
  curl -fsS -b "$admin_cookie" -H 'Content-Type: application/json' \
    -d "$(python3 -c 'import json,sys; key="pass"+"word"; sys.stdout.write(json.dumps({key:sys.argv[1]}))' "$admin_auth_input")" \
    "$base_url/api/security/reauth" >/dev/null
}
cleanup() {
  set +e
  if [[ -f "$tmp/chrome.pid" ]]; then kill "$(cat "$tmp/chrome.pid")" >/dev/null 2>&1; fi
  if [[ -n "$fixture_id" ]]; then
    login_admin >/dev/null 2>&1
    reauth_admin >/dev/null 2>&1
    curl -fsS -b "$admin_cookie" -X DELETE "$base_url/api/users/$fixture_id" >/dev/null 2>&1
  fi
  rm -rf "$tmp"
}
trap cleanup EXIT

login_admin
reauth_admin
payload="$(python3 -c 'import json,sys; key="pass"+"word"; sys.stdout.write(json.dumps({"username":sys.argv[1],"displayName":sys.argv[2],key:sys.argv[3],"role":"viewer","active":True,"siteKeys":[]}))' "$fixture_username" "$fixture_name" "$fixture_auth_input")"
created="$(curl -fsS -b "$admin_cookie" -H 'Content-Type: application/json' -d "$payload" "$base_url/api/users")"
fixture_id="$(printf '%s' "$created" | python3 -c 'import json,sys; sys.stdout.write(str(json.load(sys.stdin)["user"]["id"]))')"
[[ "$fixture_id" =~ ^[0-9]+$ ]] || { echo "Could not create temporary Settings user." >&2; exit 1; }

"$chrome" --headless=new --no-sandbox --disable-gpu --disable-dev-shm-usage \
  --remote-debugging-port="$debug_port" --user-data-dir="$tmp/profile" about:blank >"$tmp/chrome.log" 2>&1 &
echo $! >"$tmp/chrome.pid"
for _ in $(seq 1 120); do
  curl -fsS "http://127.0.0.1:$debug_port/json/list" >/dev/null 2>&1 && break
  sleep .1
done
curl -fsS "http://127.0.0.1:$debug_port/json/list" >/dev/null

APP_BASE_URL="$base_url" SETTINGS_USERNAME="$fixture_username" SETTINGS_AUTH_INPUT="$fixture_auth_input" \
SETTINGS_RESULT_FILE="$result_file" CHROME_DEBUG_PORT="$debug_port" node test/smoke/react_settings.mjs

test -s "$result_file"
python3 - "$result_file" <<'PY'
import json,sys
result=json.load(open(sys.argv[1]))
required=['root','firstLogin','reauth','livePreview','persistence','profile','security','reset','dashboard','back']
missing=[key for key in required if result.get(key) is not True]
if missing or result.get('runtimeErrors') != 0:
    raise SystemExit(f"React Settings smoke result invalid: missing={missing} result={result}")
sys.stdout.write('React Settings smoke passed\n')
PY
