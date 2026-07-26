#!/usr/bin/env bash
set -euo pipefail

base_url="${APP_BASE_URL:-http://127.0.0.1:8080}"
username="${SMOKE_USERNAME:-admin}"
password="${SMOKE_PASSWORD:-${SERVER_MANAGER_BOOTSTRAP_ADMIN_PASSWORD:?set SMOKE_PASSWORD or SERVER_MANAGER_BOOTSTRAP_ADMIN_PASSWORD}}"
container="${SMOKE_APP_CONTAINER:-server_manager_local_app}"
fixture="${SMOKE_ARCHIVE_PATH:-archive-e2e}"
cookie_jar="$(mktemp)"
temporary="$(mktemp -d)"
trap 'rm -rf "$cookie_jar" "$temporary"' EXIT

docker exec "$container" sh -lc "
rm -rf '/home/ubuntu/Workspace/$fixture'
mkdir -p '/home/ubuntu/Workspace/$fixture/nested' '/home/ubuntu/Workspace/$fixture/.private-drive' '/home/ubuntu/Workspace/$fixture/.server-manager-chat'
printf 'alpha archive\\n' > '/home/ubuntu/Workspace/$fixture/a.txt'
printf 'beta archive\\n' > '/home/ubuntu/Workspace/$fixture/nested/b.txt'
printf 'private secret\\n' > '/home/ubuntu/Workspace/$fixture/.private-drive/secret.txt'
printf 'chat secret\\n' > '/home/ubuntu/Workspace/$fixture/.server-manager-chat/secret.txt'
ln -sf /etc/passwd '/home/ubuntu/Workspace/$fixture/passwd-link'
"

curl -fsS -c "$cookie_jar" -b "$cookie_jar" -H 'Content-Type: application/json' \
  -d "$(python3 -c 'import json,sys; print(json.dumps({"username":sys.argv[1],"password":sys.argv[2]}))' "$username" "$password")" \
  "$base_url/api/auth/login" >/dev/null
curl -fsS -c "$cookie_jar" -b "$cookie_jar" -H 'Content-Type: application/json' \
  -d "$(python3 -c 'import json,sys; print(json.dumps({"password":sys.argv[1]}))' "$password")" \
  "$base_url/api/security/reauth" >/dev/null

created="$(curl -fsS -c "$cookie_jar" -b "$cookie_jar" -H 'Content-Type: application/json' \
  -d "$(python3 -c 'import json,sys; print(json.dumps({"path":sys.argv[1]}))' "$fixture")" \
  "$base_url/api/files/archive?volume=samba")"
job="$(printf '%s' "$created" | python3 -c 'import json,sys; print(json.load(sys.stdin)["job"]["id"])')"

ready=''
for _ in $(seq 1 100); do
  status="$(curl -fsS -c "$cookie_jar" -b "$cookie_jar" "$base_url/api/files/archive/$job")"
  phase="$(printf '%s' "$status" | python3 -c 'import json,sys; print(json.load(sys.stdin)["job"]["phase"])')"
  if [[ "$phase" == ready ]]; then
    ready="$status"
    break
  fi
  if [[ "$phase" == failed || "$phase" == cancelled ]]; then
    printf '%s\n' "$status"
    exit 1
  fi
  sleep 0.1
done
test -n "$ready"
printf '%s' "$ready" | python3 -c 'import json,sys; j=json.load(sys.stdin)["job"]; assert j["ready"] is True and j["percent"]==100 and j["totalFiles"]==2 and j["downloadUrl"].endswith("/download")'

curl -fsS -D "$temporary/download.headers" -c "$cookie_jar" -b "$cookie_jar" \
  "$base_url/api/files/archive/$job/download" -o "$temporary/archive.zip"
python3 - <<'PY' "$temporary/archive.zip" "$fixture"
import sys,zipfile
archive,root=sys.argv[1:]
with zipfile.ZipFile(archive) as value:
    names=set(value.namelist())
    assert f'{root}/a.txt' in names, names
    assert f'{root}/nested/b.txt' in names, names
    assert all('.private-drive' not in name and '.server-manager-chat' not in name and 'passwd-link' not in name for name in names), names
    assert value.read(f'{root}/a.txt') == b'alpha archive\n'
PY
grep -qi '^content-type: application/zip' "$temporary/download.headers"

curl -fsS -D "$temporary/drag.headers" -c "$cookie_jar" -b "$cookie_jar" \
  "$base_url/api/files/drag-download?volume=samba&path=$fixture" -o "$temporary/drag.zip"
python3 - <<'PY' "$temporary/drag.zip" "$fixture"
import sys,zipfile
archive,root=sys.argv[1:]
with zipfile.ZipFile(archive) as value:
    names=set(value.namelist())
    assert f'{root}/a.txt' in names and f'{root}/nested/b.txt' in names
PY
grep -qi '^content-type: application/zip' "$temporary/drag.headers"

printf 'archive smoke passed: job=%s files=2 drag=ok\n' "$job"
