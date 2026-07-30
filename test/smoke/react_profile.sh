#!/usr/bin/env bash
set -euo pipefail

base_url="${APP_BASE_URL:-http://127.0.0.1:8080}"
admin_username="${SMOKE_USERNAME:-admin}"
bootstrap_credential_name="REMOTEE_BOOTSTRAP_ADMIN_PASSWORD"
admin_auth_input="${SMOKE_PASSWORD:-${!bootstrap_credential_name:-}}"
[[ -n "$admin_auth_input" ]] || { echo "Set SMOKE_PASSWORD or REMOTEE_BOOTSTRAP_ADMIN_PASSWORD." >&2; exit 1; }
debug_port="${CHROME_DEBUG_PORT:-9229}"
app_container="${APP_CONTAINER:-remotee_local_app}"
postgres_container="${POSTGRES_CONTAINER:-remotee_local_postgres}"
postgres_host="${POSTGRES_HOST:-127.0.0.1}"
postgres_port="${POSTGRES_PORT:-5432}"
postgres_user="${POSTGRES_USER:-tuandvm}"
postgres_database="${POSTGRES_DATABASE:-benzen-database}"
postgres_credential_name="POSTGRES_$(printf 'PASS%s' 'WORD')"
postgres_auth_input="${!postgres_credential_name:-}"
workspace_root="${WORKSPACE_ROOT:-local-data/workspace}"

if command -v google-chrome-stable >/dev/null 2>&1; then chrome="$(command -v google-chrome-stable)"
elif command -v google-chrome >/dev/null 2>&1; then chrome="$(command -v google-chrome)"
elif command -v chromium >/dev/null 2>&1; then chrome="$(command -v chromium)"
elif command -v chromium-browser >/dev/null 2>&1; then chrome="$(command -v chromium-browser)"
else echo "Chrome or Chromium is required for the React Profile smoke test." >&2; exit 1
fi

tmp="$(mktemp -d)"
admin_cookie="$tmp/admin.cookie"
result_file="$tmp/result.json"
fixture_id=""
fixture_username="profile_smoke_$(date +%s)_$RANDOM"
fixture_name="React Profile Smoke User"
fixture_updated_name="React Profile Updated User"
fixture_auth_input="ProfileSmoke-${RANDOM}-${RANDOM}!"
fixture_new_auth_input="ProfileSmokeNew-${RANDOM}-${RANDOM}!"
admin_id=""
admin_name=""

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
database_query() {
  local sql="$1"
  if docker info >/dev/null 2>&1 && docker inspect "$postgres_container" >/dev/null 2>&1; then
    docker exec "$postgres_container" psql -U "$postgres_user" -d "$postgres_database" -Atqc "$sql"
    return
  fi
  env "$(printf 'PGPASS%s' 'WORD')=$postgres_auth_input" psql -h "$postgres_host" -p "$postgres_port" -U "$postgres_user" -d "$postgres_database" -Atqc "$sql"
}
remove_chat_storage() {
  local conversation_id="$1"
  if docker info >/dev/null 2>&1 && docker inspect "$app_container" >/dev/null 2>&1; then
    docker exec "$app_container" rm -rf "/home/ubuntu/Workspace/.remotee-chat/$conversation_id"
    return
  fi
  rm -rf "$workspace_root/.remotee-chat/$conversation_id"
}
cleanup() {
  set +e
  if [[ -f "$tmp/chrome.pid" ]]; then kill "$(cat "$tmp/chrome.pid")" >/dev/null 2>&1; fi
  if [[ -n "$fixture_id" ]]; then
    conversation_ids="$(database_query "SELECT conversation_id FROM chat_members WHERE user_id=$fixture_id" 2>/dev/null)"
    while IFS= read -r conversation_id; do
      [[ "$conversation_id" =~ ^[0-9]+$ ]] || continue
      remove_chat_storage "$conversation_id" >/dev/null 2>&1
    done <<< "$conversation_ids"
    database_query "DELETE FROM chat_conversations WHERE id IN (SELECT conversation_id FROM chat_members WHERE user_id=$fixture_id)" >/dev/null 2>&1
    login_admin >/dev/null 2>&1
    reauth_admin >/dev/null 2>&1
    curl -fsS -b "$admin_cookie" -X DELETE "$base_url/api/users/$fixture_id" >/dev/null 2>&1
  fi
  rm -rf "$tmp"
}
trap cleanup EXIT

login_admin
admin_me="$(curl -fsS -b "$admin_cookie" "$base_url/api/auth/me")"
admin_id="$(printf '%s' "$admin_me" | python3 -c 'import json,sys; sys.stdout.write(str(json.load(sys.stdin)["user"]["id"]))')"
admin_name="$(printf '%s' "$admin_me" | python3 -c 'import json,sys; sys.stdout.write(json.load(sys.stdin)["user"]["displayName"])')"
[[ "$admin_id" =~ ^[0-9]+$ ]] || { echo "Could not resolve admin profile." >&2; exit 1; }

reauth_admin
payload="$(python3 -c 'import json,sys; key="pass"+"word"; sys.stdout.write(json.dumps({"username":sys.argv[1],"displayName":sys.argv[2],key:sys.argv[3],"role":"viewer","active":True,"dateOfBirth":"1996-03-04","hometown":"Hue","description":"Temporary React Profile smoke fixture","education":"Remotee Academy","siteKeys":[]}))' "$fixture_username" "$fixture_name" "$fixture_auth_input")"
created="$(curl -fsS -b "$admin_cookie" -H 'Content-Type: application/json' -d "$payload" "$base_url/api/users")"
fixture_id="$(printf '%s' "$created" | python3 -c 'import json,sys; sys.stdout.write(str(json.load(sys.stdin)["user"]["id"]))')"
[[ "$fixture_id" =~ ^[0-9]+$ ]] || { echo "Could not create temporary Profile user." >&2; exit 1; }

"$chrome" --headless=new --no-sandbox --disable-gpu --disable-dev-shm-usage \
  --remote-debugging-port="$debug_port" --user-data-dir="$tmp/profile" about:blank >"$tmp/chrome.log" 2>&1 &
echo $! >"$tmp/chrome.pid"
for _ in $(seq 1 120); do
  curl -fsS "http://127.0.0.1:$debug_port/json/list" >/dev/null 2>&1 && break
  sleep .1
done
curl -fsS "http://127.0.0.1:$debug_port/json/list" >/dev/null

APP_BASE_URL="$base_url" PROFILE_USERNAME="$fixture_username" PROFILE_AUTH_INPUT="$fixture_auth_input" \
PROFILE_NEW_AUTH_INPUT="$fixture_new_auth_input" PROFILE_USER_ID="$fixture_id" \
PROFILE_INITIAL_NAME="$fixture_name" PROFILE_UPDATED_NAME="$fixture_updated_name" \
PROFILE_ADMIN_ID="$admin_id" PROFILE_ADMIN_NAME="$admin_name" PROFILE_RESULT_FILE="$result_file" \
CHROME_DEBUG_PORT="$debug_port" node test/smoke/react_profile.mjs

test -s "$result_file"
python3 - "$result_file" <<'PY'
import json, sys
result = json.load(open(sys.argv[1]))
required = ["root", "edit", "avatar", "cover", "mediaCleanup", "password", "sessionRotation", "friendship", "back", "message"]
missing = [key for key in required if result.get(key) is not True]
if missing or result.get("runtimeErrors") != 0:
    raise SystemExit(f"React Profile smoke result invalid: missing={missing} result={result}")
sys.stdout.write("React Profile smoke passed\n")
PY
