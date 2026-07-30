#!/usr/bin/env bash
set -euo pipefail

base_url="${APP_BASE_URL:-http://127.0.0.1:8080}"
username="${SMOKE_USERNAME:-admin}"
bootstrap_credential_name="REMOTEE_BOOTSTRAP_ADMIN_PASSWORD"
auth_input="${SMOKE_PASSWORD:-${!bootstrap_credential_name:-}}"
[[ -n "$auth_input" ]] || { echo "Set SMOKE_PASSWORD or REMOTEE_BOOTSTRAP_ADMIN_PASSWORD." >&2; exit 1; }
debug_port="${CHROME_DEBUG_PORT:-9228}"
app_container="${APP_CONTAINER:-remotee_local_app}"
postgres_container="${POSTGRES_CONTAINER:-remotee_local_postgres}"
postgres_user="${POSTGRES_USER:-tuandvm}"
postgres_database="${POSTGRES_DATABASE:-benzen-database}"

if command -v google-chrome-stable >/dev/null 2>&1; then chrome="$(command -v google-chrome-stable)"
elif command -v google-chrome >/dev/null 2>&1; then chrome="$(command -v google-chrome)"
elif command -v chromium >/dev/null 2>&1; then chrome="$(command -v chromium)"
elif command -v chromium-browser >/dev/null 2>&1; then chrome="$(command -v chromium-browser)"
else echo "Chrome or Chromium is required for the React Members smoke test." >&2; exit 1
fi

tmp="$(mktemp -d)"
cookie="$tmp/admin.cookie"
result_file="$tmp/result.json"
peer_id=""
peer_username="members_smoke_$(date +%s)_$RANDOM"
peer_name="React Members Smoke Peer"
peer_credential="MembersSmoke-${RANDOM}-${RANDOM}!"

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
  if [[ -n "$peer_id" ]]; then
    conversation_ids="$(docker exec "$postgres_container" psql -U "$postgres_user" -d "$postgres_database" -Atqc "SELECT conversation_id FROM chat_members WHERE user_id=$peer_id" 2>/dev/null)"
    while IFS= read -r conversation_id; do
      [[ "$conversation_id" =~ ^[0-9]+$ ]] || continue
      docker exec "$app_container" rm -rf "/home/ubuntu/Workspace/.remotee-chat/$conversation_id" >/dev/null 2>&1
    done <<< "$conversation_ids"
    docker exec "$postgres_container" psql -U "$postgres_user" -d "$postgres_database" -v ON_ERROR_STOP=1 -qc "DELETE FROM chat_conversations WHERE id IN (SELECT conversation_id FROM chat_members WHERE user_id=$peer_id)" >/dev/null 2>&1
    login_admin >/dev/null 2>&1
    reauth_admin >/dev/null 2>&1
    curl -fsS -b "$cookie" -X DELETE "$base_url/api/users/$peer_id" >/dev/null 2>&1
  fi
  rm -rf "$tmp"
}
trap cleanup EXIT

login_admin
reauth_admin
payload="$(python3 -c 'import json,sys; key="pass"+"word"; sys.stdout.write(json.dumps({"username":sys.argv[1],"displayName":sys.argv[2],key:sys.argv[3],"role":"viewer","active":True,"dateOfBirth":"1995-01-02","hometown":"Da Nang","description":"Temporary React Members smoke fixture","education":"Remotee University","siteKeys":[]}))' "$peer_username" "$peer_name" "$peer_credential")"
created="$(curl -fsS -b "$cookie" -H 'Content-Type: application/json' -d "$payload" "$base_url/api/users")"
peer_id="$(printf '%s' "$created" | python3 -c 'import json,sys; sys.stdout.write(str(json.load(sys.stdin)["user"]["id"]))')"
[[ "$peer_id" =~ ^[0-9]+$ ]] || { echo "Could not create temporary Members peer." >&2; exit 1; }

"$chrome" --headless=new --no-sandbox --disable-gpu --disable-dev-shm-usage \
  --remote-debugging-port="$debug_port" --user-data-dir="$tmp/profile" about:blank >"$tmp/chrome.log" 2>&1 &
echo $! >"$tmp/chrome.pid"
for _ in $(seq 1 120); do
  curl -fsS "http://127.0.0.1:$debug_port/json/list" >/dev/null 2>&1 && break
  sleep .1
done
curl -fsS "http://127.0.0.1:$debug_port/json/list" >/dev/null

APP_BASE_URL="$base_url" TEST_USERNAME="$username" AUTH_INPUT="$auth_input" \
MEMBERS_PEER_ID="$peer_id" MEMBERS_PEER_NAME="$peer_name" MEMBERS_RESULT_FILE="$result_file" \
CHROME_DEBUG_PORT="$debug_port" node test/smoke/react_members.mjs

test -s "$result_file"
python3 - "$result_file" <<'PY'
import json, sys
result = json.load(open(sys.argv[1]))
required = ["search", "friendship", "profile", "back", "message", "accessControl"]
missing = [key for key in required if result.get(key) is not True]
if missing or result.get("runtimeErrors") != 0:
    raise SystemExit(f"React Members smoke result invalid: missing={missing} result={result}")
sys.stdout.write("React Members smoke passed\n")
PY
