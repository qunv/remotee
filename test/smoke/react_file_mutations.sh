#!/usr/bin/env bash
set -euo pipefail

base_url="${APP_BASE_URL:-http://127.0.0.1:8080}"
workspace_root="${SMOKE_WORKSPACE_ROOT:-local-data/workspace}"
fixture_name="react-file-mutation-smoke-$(date +%s)"
fixture="$workspace_root/$fixture_name"
debug_port="${CHROME_DEBUG_PORT:-9239}"
credential_name="REMOTEE_BOOTSTRAP_ADMIN_PASSWORD"
auth_input="${SMOKE_PASSWORD:-${!credential_name:-}}"
[[ -n "$auth_input" ]] || { echo "Set SMOKE_PASSWORD or REMOTEE_BOOTSTRAP_ADMIN_PASSWORD." >&2; exit 1; }

if [[ -n "${CHROME_BIN:-}" ]]; then chrome="$CHROME_BIN";
elif command -v google-chrome-stable >/dev/null 2>&1; then chrome="$(command -v google-chrome-stable)";
elif command -v google-chrome >/dev/null 2>&1; then chrome="$(command -v google-chrome)";
elif command -v chromium >/dev/null 2>&1; then chrome="$(command -v chromium)";
else echo "Chrome or Chromium is required." >&2; exit 1; fi

cookie="$(mktemp)"
temporary="$(mktemp -d)"
json_login() { python3 -c 'import json,sys; sys.stdout.write(json.dumps({"username":sys.argv[1],"password":sys.argv[2]}))' "${SMOKE_USERNAME:-admin}" "$auth_input"; }
json_reauth() { python3 -c 'import json,sys; sys.stdout.write(json.dumps({"password":sys.argv[1]}))' "$auth_input"; }
login() { curl -fsS -c "$cookie" -H 'Content-Type: application/json' -d "$(json_login)" "$base_url/api/auth/login" >/dev/null; }
reauthenticate() { curl -fsS -b "$cookie" -H 'Content-Type: application/json' -d "$(json_reauth)" "$base_url/api/security/reauth" >/dev/null; }
rebuild_index() {
  curl -fsS -b "$cookie" -X POST "$base_url/api/files/index/rebuild" >/dev/null
  for _ in $(seq 1 100); do
    body="$(curl -fsS -b "$cookie" "$base_url/api/files/index/status")"
    status="$(printf '%s' "$body" | python3 -c 'import json,sys; sys.stdout.write(str(json.load(sys.stdin).get("status","")))')"
    [[ "$status" == ready ]] && return 0
    [[ "$status" == error ]] && return 1
    sleep .2
  done
  return 1
}
purge_fixture_trash() {
  trash="$(curl -fsS -b "$cookie" "$base_url/api/drive/trash" 2>/dev/null || printf '{"items":[]}')"
  printf '%s' "$trash" | python3 -c 'import json,sys; prefix=sys.argv[1]; [sys.stdout.write(str(item.get("id"))+"\n") for item in json.load(sys.stdin).get("items",[]) if str(item.get("originalPath","")).startswith(prefix)]' "$fixture_name" | while read -r id; do
    [[ -n "$id" ]] && curl -fsS -b "$cookie" -X DELETE "$base_url/api/drive/trash?id=$(python3 -c 'import sys,urllib.parse; sys.stdout.write(urllib.parse.quote(sys.argv[1]))' "$id")" >/dev/null 2>&1 || true
  done
}
cleanup() {
  if [[ -f "$temporary/chrome.pid" ]]; then
    pid="$(cat "$temporary/chrome.pid")"
    kill "$pid" >/dev/null 2>&1 || true
    for _ in $(seq 1 30); do kill -0 "$pid" >/dev/null 2>&1 || break; sleep .1; done
    kill -9 "$pid" >/dev/null 2>&1 || true
    wait "$pid" >/dev/null 2>&1 || true
  fi
  login >/dev/null 2>&1 || true
  reauthenticate >/dev/null 2>&1 || true
  encoded_fixture="$(python3 -c 'import sys,urllib.parse; sys.stdout.write(urllib.parse.quote(sys.argv[1]))' "$fixture_name")"
  curl -fsS -b "$cookie" -X DELETE "$base_url/api/files?volume=samba&path=$encoded_fixture" >/dev/null 2>&1 || true
  purge_fixture_trash
  rebuild_index >/dev/null 2>&1 || true
  rm -rf "$temporary" "$cookie" >/dev/null 2>&1 || true
}
trap cleanup EXIT

curl -fsS "$base_url/readyz" >/dev/null
login
reauthenticate
rebuild_index

"$chrome" --headless=new --no-sandbox --disable-gpu --disable-dev-shm-usage \
  --remote-debugging-port="$debug_port" --user-data-dir="$temporary/profile" about:blank \
  >"$temporary/chrome.log" 2>&1 &
echo $! >"$temporary/chrome.pid"
for _ in $(seq 1 100); do curl -fsS "http://127.0.0.1:$debug_port/json/version" >/dev/null 2>&1 && break; sleep .1; done

APP_BASE_URL="$base_url" AUTH_INPUT="$auth_input" TEST_USERNAME="${SMOKE_USERNAME:-admin}" \
CHROME_DEBUG_PORT="$debug_port" FIXTURE_NAME="$fixture_name" node test/smoke/react_file_mutations.mjs
