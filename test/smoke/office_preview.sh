#!/usr/bin/env bash
set -euo pipefail

base_url="${APP_BASE_URL:-http://127.0.0.1:8080}"
username="${SMOKE_USERNAME:-admin}"
password="${SMOKE_PASSWORD:-${SERVER_MANAGER_BOOTSTRAP_ADMIN_PASSWORD:?set SMOKE_PASSWORD or SERVER_MANAGER_BOOTSTRAP_ADMIN_PASSWORD}}"
container="${SMOKE_APP_CONTAINER:-server_manager_local_app}"
cookie_jar="$(mktemp)"
temporary="$(mktemp -d)"
fixture="office-preview-smoke-$$.odt"
cleanup() {
  rm -rf "$cookie_jar" "$temporary"
  docker exec "$container" sh -lc "rm -f '/home/ubuntu/Workspace/$fixture' '/home/ubuntu/Workspace/office-preview-unsupported-$$.txt'" >/dev/null 2>&1 || true
}
trap cleanup EXIT

python3 - <<'PY' "$temporary/$fixture"
import sys
import zipfile

path = sys.argv[1]
content = '''<?xml version="1.0" encoding="UTF-8"?>
<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" office:version="1.2"><office:body><office:text><text:p>Native Go Office Preview smoke test</text:p></office:text></office:body></office:document-content>'''
manifest = '''<?xml version="1.0" encoding="UTF-8"?>
<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2"><manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.text"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/></manifest:manifest>'''
with zipfile.ZipFile(path, "w") as archive:
    archive.writestr("mimetype", "application/vnd.oasis.opendocument.text", compress_type=zipfile.ZIP_STORED)
    archive.writestr("content.xml", content)
    archive.writestr("META-INF/manifest.xml", manifest)
PY

docker cp "$temporary/$fixture" "$container:/home/ubuntu/Workspace/$fixture" >/dev/null
docker exec "$container" sh -lc "printf 'unsupported\n' > '/home/ubuntu/Workspace/office-preview-unsupported-$$.txt'"

curl -fsS -c "$cookie_jar" -b "$cookie_jar" -H 'Content-Type: application/json' \
  -d "$(python3 -c 'import json,sys; print(json.dumps({"username":sys.argv[1],"password":sys.argv[2]}))' "$username" "$password")" \
  "$base_url/api/auth/login" >/dev/null
encoded="$(python3 -c 'import sys,urllib.parse; print(urllib.parse.quote(sys.argv[1],safe=""))' "$fixture")"

curl -fsS -D "$temporary/first.headers" -c "$cookie_jar" -b "$cookie_jar" \
  "$base_url/api/drive/office-preview?path=$encoded" -o "$temporary/first.pdf"
head -c 5 "$temporary/first.pdf" | grep -q '^%PDF-'
grep -qi '^content-type: application/pdf' "$temporary/first.headers"
grep -qi '^content-disposition: inline' "$temporary/first.headers"
grep -qi '^x-frame-options: SAMEORIGIN' "$temporary/first.headers"
grep -qi '^x-office-preview-cache: miss' "$temporary/first.headers"

curl -fsS -D "$temporary/second.headers" -c "$cookie_jar" -b "$cookie_jar" \
  "$base_url/api/drive/office-preview?path=$encoded" -o "$temporary/second.pdf"
cmp "$temporary/first.pdf" "$temporary/second.pdf"
grep -qi '^x-office-preview-cache: hit' "$temporary/second.headers"

unsupported_status="$(curl -sS -o "$temporary/unsupported.json" -w '%{http_code}' \
  -c "$cookie_jar" -b "$cookie_jar" \
  "$base_url/api/drive/office-preview?path=office-preview-unsupported-$$.txt")"
test "$unsupported_status" = 415

printf 'office preview smoke passed: file=%s bytes=%s cache=miss/hit unsupported=%s\n' \
  "$fixture" "$(stat -c %s "$temporary/first.pdf")" "$unsupported_status"
