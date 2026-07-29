#!/usr/bin/env bash
set -euo pipefail

base_url="${APP_BASE_URL:-http://127.0.0.1:8080}"
workspace_root="${SMOKE_WORKSPACE_ROOT:-local-data/workspace}"
fixture="$workspace_root/react-files-smoke"
debug_port="${CHROME_DEBUG_PORT:-9238}"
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
login() {
  local payload
  payload="$(python3 -c 'import json,sys; sys.stdout.write(json.dumps({"username":sys.argv[1],"password":sys.argv[2]}))' "${SMOKE_USERNAME:-admin}" "$auth_input")"
  curl -fsS -c "$cookie" -H 'Content-Type: application/json' -d "$payload" "$base_url/api/auth/login" >/dev/null
}
reauthenticate() {
  local payload
  payload="$(python3 -c 'import json,sys; sys.stdout.write(json.dumps({"password":sys.argv[1]}))' "$auth_input")"
  curl -fsS -b "$cookie" -H 'Content-Type: application/json' -d "$payload" "$base_url/api/security/reauth" >/dev/null
}
rebuild_index() {
  curl -fsS -b "$cookie" -X POST "$base_url/api/files/index/rebuild" >/dev/null
  for _ in $(seq 1 100); do
    local body status
    body="$(curl -fsS -b "$cookie" "$base_url/api/files/index/status")"
    status="$(printf '%s' "$body" | python3 -c 'import json,sys; sys.stdout.write(str(json.load(sys.stdin).get("status","")))')"
    [[ "$status" == ready ]] && return 0
    [[ "$status" == error ]] && { printf '%s\n' "$body" >&2; return 1; }
    sleep .2
  done
  echo "File index rebuild timed out." >&2
  return 1
}
cleanup() {
  if [[ -f "$temporary/chrome.pid" ]]; then
    pid="$(cat "$temporary/chrome.pid")"
    kill "$pid" >/dev/null 2>&1 || true
    for _ in $(seq 1 30); do kill -0 "$pid" >/dev/null 2>&1 || break; sleep .1; done
    kill -9 "$pid" >/dev/null 2>&1 || true
    wait "$pid" >/dev/null 2>&1 || true
  fi
  rm -rf "$fixture"
  login >/dev/null 2>&1 || true
  reauthenticate >/dev/null 2>&1 || true
  rebuild_index >/dev/null 2>&1 || true
  rm -rf "$temporary" "$cookie" >/dev/null 2>&1 || true
}
trap cleanup EXIT

curl -fsS "$base_url/readyz" >/dev/null
rm -rf "$fixture"
mkdir -p "$fixture/nested"
printf 'Remotee React Files smoke fixture\nLine two for text preview.\n' > "$fixture/readme.txt"
printf 'Nested file\n' > "$fixture/nested/nested.txt"
printf '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><rect width="160" height="90" fill="#eef3ff"/><text x="20" y="50">Remotee</text></svg>' > "$fixture/preview.svg"
login
reauthenticate
rebuild_index

"$chrome" --headless=new --no-sandbox --disable-gpu --disable-dev-shm-usage \
  --remote-debugging-port="$debug_port" --user-data-dir="$temporary/profile" about:blank \
  >"$temporary/chrome.log" 2>&1 &
echo $! >"$temporary/chrome.pid"
for _ in $(seq 1 100); do curl -fsS "http://127.0.0.1:$debug_port/json/version" >/dev/null 2>&1 && break; sleep .1; done

APP_BASE_URL="$base_url" AUTH_INPUT="$auth_input" TEST_USERNAME="${SMOKE_USERNAME:-admin}" \
CHROME_DEBUG_PORT="$debug_port" node test/smoke/react_files.mjs
