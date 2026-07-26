#!/usr/bin/env bash
set -euo pipefail

base_url="${APP_BASE_URL:-http://127.0.0.1:8080}"
username="${SMOKE_USERNAME:-admin}"
password="${SMOKE_PASSWORD:-${SERVER_MANAGER_BOOTSTRAP_ADMIN_PASSWORD:?set SMOKE_PASSWORD or SERVER_MANAGER_BOOTSTRAP_ADMIN_PASSWORD}}"
postgres_container="${POSTGRES_CONTAINER:-server_manager_local_postgres}"
postgres_user="${POSTGRES_USER:-tuandvm}"
postgres_database="${POSTGRES_DATABASE:-benzen-database}"
cookie_jar="$(mktemp)"
stack_key="remotee-e2e-$(date +%H%M%S)"
stack_id=""

cleanup() {
  if [[ -n "$stack_id" ]]; then
    curl -sS --cookie "$cookie_jar" -X DELETE "$base_url/api/docker/stacks/$stack_id" >/dev/null 2>&1 || true
  fi
  rm -f "$cookie_jar"
}
trap cleanup EXIT

post_json() {
  curl --fail --silent --show-error --cookie "$cookie_jar" --cookie-jar "$cookie_jar" \
    -H 'Content-Type: application/json' --data "$2" "$base_url$1"
}

curl --fail --silent --show-error --cookie-jar "$cookie_jar" \
  -H 'Content-Type: application/json' \
  --data "$(python3 -c 'import json,sys; print(json.dumps({"username":sys.argv[1],"password":sys.argv[2]}))' "$username" "$password")" \
  "$base_url/api/auth/login" >/dev/null
post_json /api/security/reauth "$(python3 -c 'import json,sys; print(json.dumps({"password":sys.argv[1]}))' "$password")" >/dev/null

compose_yaml='services:
  worker:
    image: busybox:1.36
    command: ["sh", "-c", "echo GREETING=$$GREETING; echo TOKEN_BYTES=$$(wc -c </run/secrets/token); sleep 600"]
    environment:
      GREETING: ${GREETING}
    secrets:
      - token
secrets:
  token:
    file: ./secrets/token
'

create_payload="$(python3 - "$stack_key" "$compose_yaml" <<'PY'
import json,sys
print(json.dumps({
    "key":sys.argv[1], "name":"Remotee E2E", "description":"native stack test",
    "composeYaml":sys.argv[2], "environment":{"GREETING":"hello-v1"},
    "secrets":{"token":"super-secret-e2e"}, "note":"version one", "deploy":True,
}))
PY
)"
created="$(post_json /api/docker/stacks "$create_payload")"
stack_id="$(python3 -c 'import json,sys; value=json.load(sys.stdin); assert value["ok"] and value["deployed"]; print(value["id"])' <<<"$created")"
echo "stack smoke: created id=$stack_id key=$stack_key"

listing="$(curl --fail --silent --show-error --cookie "$cookie_jar" "$base_url/api/docker/stacks")"
detail="$(curl --fail --silent --show-error --cookie "$cookie_jar" "$base_url/api/docker/stacks/$stack_id")"
python3 - "$stack_key" "$listing" "$detail" <<'PY'
import json,sys
key=sys.argv[1]; listing=json.loads(sys.argv[2]); detail=json.loads(sys.argv[3])
item=next(item for item in listing["items"] if item["key"]==key)
assert item["managed"] and item["deployedVersionId"]==item["currentVersionId"]
assert item["state"] in ("running","partial")
assert detail["secrets"]=={"token":"__SERVER_MANAGER_KEEP_SECRET__"}
assert detail["secretNames"]==["token"]
assert detail["environment"]=={"GREETING":"hello-v1"}
assert detail["version"]==1 and len(detail["versions"])==1
PY
echo 'stack smoke: list/detail/masking passed'

logs=''
for _ in $(seq 1 30); do
  logs="$(curl --fail --silent --show-error --cookie "$cookie_jar" "$base_url/api/docker/stacks/$stack_id/logs?tail=50")"
  grep -q 'GREETING=hello-v1' <<<"$logs" && break
  sleep 1
done
python3 - "$logs" <<'PY'
import json,sys
value=json.loads(sys.argv[1])
assert "GREETING=hello-v1" in value["logs"]
assert "super-secret-e2e" not in value["logs"]
assert "TOKEN_BYTES=" in value["logs"]
PY
echo 'stack smoke: logs/no-secret-leak passed'

update_payload="$(python3 - "$compose_yaml" <<'PY'
import json,sys
print(json.dumps({
    "name":"Remotee E2E v2", "description":"native stack test v2",
    "composeYaml":sys.argv[1], "environment":{"GREETING":"hello-v2"},
    "secrets":{"token":"__SERVER_MANAGER_KEEP_SECRET__"}, "note":"version two", "deploy":False,
}))
PY
)"
updated="$(curl --fail --silent --show-error --cookie "$cookie_jar" -H 'Content-Type: application/json' -X PUT --data "$update_payload" "$base_url/api/docker/stacks/$stack_id")"
python3 -c 'import json,sys; value=json.load(sys.stdin); assert value["ok"] and value["version"]==2 and not value["deployed"]' <<<"$updated"
detail="$(curl --fail --silent --show-error --cookie "$cookie_jar" "$base_url/api/docker/stacks/$stack_id")"
old_version="$(python3 -c 'import json,sys; value=json.load(sys.stdin); assert value["hasPendingVersion"]; print(next(item["id"] for item in value["versions"] if item["number"]==1))' <<<"$detail")"

post_json "/api/docker/stacks/$stack_id/actions/start" '{}' >/dev/null
rollback="$(post_json "/api/docker/stacks/$stack_id/versions/$old_version/rollback" '{"deploy":true}')"
python3 -c 'import json,sys; value=json.load(sys.stdin); assert value["ok"] and value["version"]==1 and value["deployed"]' <<<"$rollback"

encrypted="$(docker exec "$postgres_container" psql -U "$postgres_user" -d "$postgres_database" -Atc "SELECT position('super-secret-e2e' in encode(secrets_cipher,'escape'))=0 AND position('hello-v1' in encode(environment_cipher,'escape'))=0 FROM docker_stack_versions WHERE stack_id=$stack_id ORDER BY version_number LIMIT 1")"
test "$encrypted" = t

audit="$(docker exec "$postgres_container" psql -U "$postgres_user" -d "$postgres_database" -Atc "SELECT string_agg(action,',' ORDER BY id) FROM audit_logs WHERE target='$stack_key'")"
for expected in docker.stack.create docker.stack.version.create docker.stack.start docker.stack.rollback; do
  grep -q "$expected" <<<"$audit"
done

curl --fail --silent --show-error --cookie "$cookie_jar" -X DELETE "$base_url/api/docker/stacks/$stack_id" >/dev/null
stack_id=""
! docker ps -a --format '{{.Label "com.docker.compose.project"}}' | grep -qx "$stack_key"
echo "docker stack smoke passed: $stack_key"
trap - EXIT
rm -f "$cookie_jar"
