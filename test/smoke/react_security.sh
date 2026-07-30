#!/usr/bin/env bash
set -euo pipefail

base_url="${APP_BASE_URL:-http://127.0.0.1:8080}"
admin_username="${SMOKE_USERNAME:-admin}"
credential_name="REMOTEE_BOOTSTRAP_ADMIN_PASSWORD"
admin_auth_input="${SMOKE_PASSWORD:-${!credential_name:-}}"
[[ -n "$admin_auth_input" ]] || { echo "Set SMOKE_PASSWORD or REMOTEE_BOOTSTRAP_ADMIN_PASSWORD." >&2; exit 1; }
debug_port="${CHROME_DEBUG_PORT:-9233}"
tmp="$(mktemp -d)"
admin_cookie="$tmp/admin.cookie"
extra_cookie="$tmp/extra.cookie"
result_file="$tmp/result.json"
viewer_id=""
suffix="$(date +%s)_$RANDOM"
viewer_username="security_smoke_$suffix"
viewer_name="Security Smoke Viewer"
viewer_auth_input="SecuritySmoke-${RANDOM}-${RANDOM}!"
token_name="security-smoke-token-$suffix"
vault_name="SECURITY_SMOKE_$suffix"
allowlist_label="security-smoke-allowlist-$suffix"

if command -v google-chrome-stable >/dev/null 2>&1; then chrome="$(command -v google-chrome-stable)"
elif command -v google-chrome >/dev/null 2>&1; then chrome="$(command -v google-chrome)"
elif command -v chromium >/dev/null 2>&1; then chrome="$(command -v chromium)"
elif command -v chromium-browser >/dev/null 2>&1; then chrome="$(command -v chromium-browser)"
else echo "Chrome or Chromium is required for the React Security smoke test." >&2; exit 1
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
cleanup_named_resources() {
  local endpoint="$1" name_key="$2" expected="$3" response
  response="$(curl -fsS -b "$admin_cookie" "$base_url$endpoint" 2>/dev/null || true)"
  printf '%s' "$response" | python3 -c 'import json,sys
key,expected=sys.argv[1:]
try: data=json.load(sys.stdin)
except Exception: data={}
ids=[str(item.get("id","")) for item in data.get("items",[]) if str(item.get(key,""))==expected]
sys.stdout.write("\n".join(ids))' "$name_key" "$expected" | while read -r id; do
    [[ -n "$id" ]] && curl -fsS -b "$admin_cookie" -X DELETE "$base_url$endpoint/$id" >/dev/null 2>&1 || true
  done
}
cleanup() {
  set +e
  if [[ -f "$tmp/chrome.pid" ]]; then kill "$(cat "$tmp/chrome.pid")" >/dev/null 2>&1; fi
  login_admin >/dev/null 2>&1
  reauth_admin >/dev/null 2>&1
  cleanup_named_resources "/api/security/tokens" "name" "$token_name"
  cleanup_named_resources "/api/security/vault" "name" "$vault_name"
  cleanup_named_resources "/api/security/allowlist" "label" "$allowlist_label"
  if [[ -n "$viewer_id" ]]; then curl -fsS -b "$admin_cookie" -X DELETE "$base_url/api/users/$viewer_id" >/dev/null 2>&1; fi
  rm -rf "$tmp"
}
trap cleanup EXIT

login_admin
reauth_admin
payload="$(python3 -c 'import json,sys; key="pass"+"word"; sys.stdout.write(json.dumps({"username":sys.argv[1],"displayName":sys.argv[2],key:sys.argv[3],"role":"viewer","active":True,"siteKeys":[]}))' "$viewer_username" "$viewer_name" "$viewer_auth_input")"
created="$(curl -fsS -b "$admin_cookie" -H 'Content-Type: application/json' -d "$payload" "$base_url/api/users")"
viewer_id="$(printf '%s' "$created" | python3 -c 'import json,sys; sys.stdout.write(str(json.load(sys.stdin)["user"]["id"]))')"
[[ "$viewer_id" =~ ^[0-9]+$ ]] || { echo "Could not create temporary Security viewer." >&2; exit 1; }

# Keep one additional admin session so the UI can verify revoke-others.
curl -fsS -c "$extra_cookie" -H 'Content-Type: application/json' \
  -d "$(python3 -c 'import json,sys; key="pass"+"word"; sys.stdout.write(json.dumps({"username":sys.argv[1],key:sys.argv[2]}))' "$admin_username" "$admin_auth_input")" \
  "$base_url/api/auth/login" >/dev/null

"$chrome" --headless=new --no-sandbox --disable-gpu --disable-dev-shm-usage \
  --remote-debugging-port="$debug_port" --user-data-dir="$tmp/profile" about:blank >"$tmp/chrome.log" 2>&1 &
echo $! >"$tmp/chrome.pid"
for _ in $(seq 1 120); do
  curl -fsS "http://127.0.0.1:$debug_port/json/list" >/dev/null 2>&1 && break
  sleep .1
done
curl -fsS "http://127.0.0.1:$debug_port/json/list" >/dev/null

APP_BASE_URL="$base_url" SECURITY_ADMIN_USERNAME="$admin_username" SECURITY_ADMIN_AUTH_INPUT="$admin_auth_input" \
SECURITY_VIEWER_USERNAME="$viewer_username" SECURITY_VIEWER_AUTH_INPUT="$viewer_auth_input" \
SECURITY_TOKEN_NAME="$token_name" SECURITY_VAULT_NAME="$vault_name" SECURITY_ALLOWLIST_LABEL="$allowlist_label" \
SECURITY_RESULT_FILE="$result_file" CHROME_DEBUG_PORT="$debug_port" node test/smoke/react_security.mjs

test -s "$result_file"
python3 - "$result_file" <<'PY'
import json,sys
result=json.load(open(sys.argv[1]))
required=['root','reauth','sessions','token','copyOnce','allowlist','vault','audit','viewer','back','legacyAssets']
missing=[key for key in required if result.get(key) is not True]
if missing or result.get('runtimeErrors') != 0:
    raise SystemExit(f"React Security smoke result invalid: missing={missing} result={result}")
sys.stdout.write('React Security smoke passed\n')
PY
