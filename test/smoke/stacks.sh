#!/usr/bin/env bash
set -euo pipefail

base_url="${APP_BASE_URL:-http://127.0.0.1:8080}"
username="${SMOKE_USERNAME:-admin}"
password="${SMOKE_PASSWORD:-${REMOTEE_BOOTSTRAP_ADMIN_PASSWORD:?set SMOKE_PASSWORD or REMOTEE_BOOTSTRAP_ADMIN_PASSWORD}}"
postgres_container="${POSTGRES_CONTAINER:-remotee_local_postgres}"
postgres_user="${POSTGRES_USER:-tuandvm}"
postgres_database="${POSTGRES_DATABASE:-benzen-database}"
cookie_jar="$(mktemp)"
stack_key="remotee-e2e-$(date +%H%M%S)"
stack_id=""

cleanup() {
  if [[ -n "$stack_id" ]]; then
    active_ids="$(curl -sS --cookie "$cookie_jar" "$base_url/api/docker/stacks/$stack_id/deployments?limit=100" 2>/dev/null | python3 -c 'import json,sys
try:
 value=json.load(sys.stdin)
 sys.stdout.write(" ".join(str(item["id"]) for item in value.get("items",[]) if item.get("status") in ("queued","running")))
except Exception:
 pass' || true)"
    for deployment_id in $active_ids; do
      curl -sS --cookie "$cookie_jar" -X POST "$base_url/api/docker/stacks/$stack_id/deployments/$deployment_id/cancel" >/dev/null 2>&1 || true
    done
    for _ in $(seq 1 10); do
      active_count="$(docker exec "$postgres_container" psql -U "$postgres_user" -d "$postgres_database" -Atc "SELECT COUNT(*) FROM docker_stack_deployments WHERE stack_id=$stack_id AND status IN ('queued','running')" 2>/dev/null || echo 1)"
      test "$active_count" = 0 && break
      sleep 1
    done
    curl -sS --cookie "$cookie_jar" -X DELETE "$base_url/api/docker/stacks/$stack_id" >/dev/null 2>&1 || true
  fi
  rm -f "$cookie_jar"
}
trap cleanup EXIT

post_json() {
  curl --fail --silent --show-error --cookie "$cookie_jar" --cookie-jar "$cookie_jar" \
    -H 'Content-Type: application/json' --data "$2" "$base_url$1"
}

post_with_key() {
  curl --fail --silent --show-error --cookie "$cookie_jar" --cookie-jar "$cookie_jar" \
    -H 'Content-Type: application/json' -H "Idempotency-Key: $3" -X POST --data "$2" "$base_url$1"
}

wait_deployment() {
  local deployment_id="$1"
  local response item
  for _ in $(seq 1 180); do
    response="$(curl --fail --silent --show-error --cookie "$cookie_jar" "$base_url/api/docker/stacks/$stack_id/deployments?limit=100")"
    item="$(python3 - "$deployment_id" "$response" <<'PY'
import json,sys
wanted=int(sys.argv[1]); value=json.loads(sys.argv[2])
item=next((item for item in value["items"] if item["id"]==wanted),None)
if item and item["status"] in ("succeeded","failed","cancelled"):
    sys.stdout.write(json.dumps(item,separators=(",",":")))
PY
)"
    if [[ -n "$item" ]]; then
      printf '%s\n' "$item"
      return 0
    fi
    sleep 1
  done
  echo "deployment $deployment_id did not finish" >&2
  return 1
}

curl --fail --silent --show-error --cookie-jar "$cookie_jar" \
  -H 'Content-Type: application/json' \
  --data "$(python3 -c 'import json,sys; sys.stdout.write(json.dumps({"username":sys.argv[1],"password":sys.argv[2]}))' "$username" "$password")" \
  "$base_url/api/auth/login" >/dev/null
post_json /api/security/reauth "$(python3 -c 'import json,sys; sys.stdout.write(json.dumps({"password":sys.argv[1]}))' "$password")" >/dev/null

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
sys.stdout.write(json.dumps({
    "key":sys.argv[1], "name":"Remotee E2E", "description":"native stack test",
    "composeYaml":sys.argv[2], "environment":{"GREETING":"hello-v1"},
    "secrets":{"token":"super-secret-e2e"}, "note":"version one", "deploy":True,
}))
PY
)"
created="$(curl --fail --silent --show-error --cookie "$cookie_jar" --cookie-jar "$cookie_jar" -H 'Content-Type: application/json' -H 'Idempotency-Key: create-stack-e2e' --data "$create_payload" "$base_url/api/docker/stacks")"
read -r stack_id create_deployment_id <<<"$(python3 -c 'import json,sys; v=json.load(sys.stdin); assert v["ok"] and v["queued"] and not v["deployed"]; sys.stdout.write("%s %s"%(v["id"],v["deploymentId"]))' <<<"$created")"
create_deployment="$(wait_deployment "$create_deployment_id")"
python3 - "$create_deployment" <<'PY'
import json,sys
item=json.loads(sys.argv[1])
assert item["action"]=="create" and item["status"]=="succeeded" and item["version"]==1
assert item["attempt"]==1 and item["durationMs"]>=0 and item["actor"]
assert "super-secret-e2e" not in item["output"]+item["errorMessage"]
PY
echo "stack smoke: asynchronous create succeeded id=$stack_id deployment=$create_deployment_id"

listing="$(curl --fail --silent --show-error --cookie "$cookie_jar" "$base_url/api/docker/stacks")"
detail="$(curl --fail --silent --show-error --cookie "$cookie_jar" "$base_url/api/docker/stacks/$stack_id")"
python3 - "$stack_key" "$listing" "$detail" <<'PY'
import json,sys
key=sys.argv[1]; listing=json.loads(sys.argv[2]); detail=json.loads(sys.argv[3])
item=next(item for item in listing["items"] if item["key"]==key)
assert item["managed"] and item["deployedVersionId"]==item["currentVersionId"]
assert item["state"] in ("running","partial")
assert detail["secrets"]=={"token":"__REMOTEE_KEEP_SECRET__"}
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

start_one="$(post_with_key "/api/docker/stacks/$stack_id/actions/start" '{}' 'manual-start-e2e')"
start_two="$(post_with_key "/api/docker/stacks/$stack_id/actions/start" '{}' 'manual-start-e2e')"
read -r start_deployment_id duplicate_deployment_id duplicate_reused <<<"$(python3 - "$start_one" "$start_two" <<'PY'
import json,sys
first,second=map(json.loads,sys.argv[1:])
assert first["ok"] and second["ok"] and second["reused"]
sys.stdout.write("%s %s %s"%(first["deploymentId"],second["deploymentId"],str(second["reused"]).lower()))
PY
)"
test "$start_deployment_id" = "$duplicate_deployment_id"
test "$duplicate_reused" = true
start_deployment="$(wait_deployment "$start_deployment_id")"
python3 -c 'import json,sys; item=json.loads(sys.argv[1]); assert item["status"]=="succeeded" and item["action"]=="start"' "$start_deployment"
echo 'stack smoke: idempotent enqueue passed'

actor_id="$(docker exec "$postgres_container" psql -U "$postgres_user" -d "$postgres_database" -Atc "SELECT id FROM app_users WHERE username='$username'")"
current_version_id="$(docker exec "$postgres_container" psql -U "$postgres_user" -d "$postgres_database" -Atc "SELECT current_version_id FROM docker_stacks WHERE id=$stack_id")"
cancellable_deployment_id="$(docker exec "$postgres_container" psql -U "$postgres_user" -d "$postgres_database" -Atc "INSERT INTO docker_stack_deployments(stack_id,version_id,action,status,actor_id,available_at) VALUES($stack_id,$current_version_id,'start','queued',$actor_id,NOW()+INTERVAL '5 minutes') RETURNING id" | head -1)"
cancelled="$(curl --fail --silent --show-error --cookie "$cookie_jar" -X POST "$base_url/api/docker/stacks/$stack_id/deployments/$cancellable_deployment_id/cancel")"
python3 -c 'import json,sys; v=json.load(sys.stdin); assert v["ok"] and v["deployment"]["status"]=="cancelled" and v["deployment"]["retryable"]' <<<"$cancelled"
cancel_retry="$(curl --fail --silent --show-error --cookie "$cookie_jar" -X POST "$base_url/api/docker/stacks/$stack_id/deployments/$cancellable_deployment_id/retry")"
cancel_retry_id="$(python3 -c 'import json,sys; v=json.load(sys.stdin); assert v["ok"]; sys.stdout.write(str(v["deploymentId"]))' <<<"$cancel_retry")"
cancel_retry_deployment="$(wait_deployment "$cancel_retry_id")"
python3 - "$cancellable_deployment_id" "$cancel_retry_deployment" <<'PY'
import json,sys
item=json.loads(sys.argv[2])
assert item["status"]=="succeeded" and item["attempt"]==2
assert item["parentDeploymentId"]==int(sys.argv[1])
PY
echo 'stack smoke: queued cancellation and retry passed'

failing_compose_yaml='services:
  worker:
    image: remotee-e2e-image-that-does-not-exist:latest
    pull_policy: never
    command: ["sleep", "600"]
'
update_payload="$(python3 - "$failing_compose_yaml" <<'PY'
import json,sys
sys.stdout.write(json.dumps({
    "name":"Remotee E2E v2", "description":"native stack test v2",
    "composeYaml":sys.argv[1], "environment":{"GREETING":"hello-v2"},
    "secrets":{"token":"__REMOTEE_KEEP_SECRET__"}, "note":"version two", "deploy":False,
}))
PY
)"
updated="$(curl --fail --silent --show-error --cookie "$cookie_jar" -H 'Content-Type: application/json' -X PUT --data "$update_payload" "$base_url/api/docker/stacks/$stack_id")"
python3 -c 'import json,sys; value=json.load(sys.stdin); assert value["ok"] and value["version"]==2 and not value["deployed"]' <<<"$updated"
detail="$(curl --fail --silent --show-error --cookie "$cookie_jar" "$base_url/api/docker/stacks/$stack_id")"
old_version="$(python3 -c 'import json,sys; value=json.load(sys.stdin); assert value["hasPendingVersion"]; sys.stdout.write(str(next(item["id"] for item in value["versions"] if item["number"]==1)))' <<<"$detail")"

failed_enqueue="$(post_with_key "/api/docker/stacks/$stack_id/actions/start" '{}' 'failing-start-e2e')"
failed_deployment_id="$(python3 -c 'import json,sys; v=json.load(sys.stdin); assert v["queued"]; sys.stdout.write(str(v["deploymentId"]))' <<<"$failed_enqueue")"
failed_deployment="$(wait_deployment "$failed_deployment_id")"
python3 -c 'import json,sys; item=json.loads(sys.argv[1]); assert item["status"]=="failed" and item["errorMessage"]' "$failed_deployment"

retry_enqueue="$(curl --fail --silent --show-error --cookie "$cookie_jar" -X POST "$base_url/api/docker/stacks/$stack_id/deployments/$failed_deployment_id/retry")"
retry_deployment_id="$(python3 -c 'import json,sys; v=json.load(sys.stdin); assert v["queued"] and not v["reused"]; sys.stdout.write(str(v["deploymentId"]))' <<<"$retry_enqueue")"
retry_deployment="$(wait_deployment "$retry_deployment_id")"
python3 - "$failed_deployment_id" "$retry_deployment" <<'PY'
import json,sys
item=json.loads(sys.argv[2])
assert item["status"]=="failed" and item["attempt"]==2
assert item["parentDeploymentId"]==int(sys.argv[1])
PY
echo 'stack smoke: failed deployment and retry passed'

rollback="$(post_json "/api/docker/stacks/$stack_id/versions/$old_version/rollback" '{"deploy":true}')"
rollback_deployment_id="$(python3 -c 'import json,sys; v=json.load(sys.stdin); assert v["queued"] and v["version"]==1; sys.stdout.write(str(v["deploymentId"]))' <<<"$rollback")"
rollback_deployment="$(wait_deployment "$rollback_deployment_id")"
python3 -c 'import json,sys; item=json.loads(sys.argv[1]); assert item["status"]=="succeeded" and item["action"]=="rollback" and item["version"]==1' "$rollback_deployment"

encrypted="$(docker exec "$postgres_container" psql -U "$postgres_user" -d "$postgres_database" -Atc "SELECT position('super-secret-e2e' in encode(secrets_cipher,'escape'))=0 AND position('hello-v1' in encode(environment_cipher,'escape'))=0 FROM docker_stack_versions WHERE stack_id=$stack_id ORDER BY version_number LIMIT 1")"
test "$encrypted" = t

for _ in $(seq 1 30); do
  active_outbox="$(docker exec "$postgres_container" psql -U "$postgres_user" -d "$postgres_database" -Atc "SELECT COUNT(*) FROM event_outbox WHERE payload->>'stackId'='$stack_id' AND status IN ('pending','publishing')")"
  test "$active_outbox" = 0 && break
  sleep 1
done
test "$active_outbox" = 0
outbox_summary="$(docker exec "$postgres_container" psql -U "$postgres_user" -d "$postgres_database" -Atc "SELECT COUNT(*),BOOL_AND(status='published'),BOOL_AND(position('super-secret-e2e' in payload::text)=0) FROM event_outbox WHERE payload->>'stackId'='$stack_id'")"
python3 - "$outbox_summary" <<'PY'
import sys
count,published,redacted=sys.argv[1].split('|')
assert int(count)>=12 and published=='t' and redacted=='t'
PY

audit="$(docker exec "$postgres_container" psql -U "$postgres_user" -d "$postgres_database" -Atc "SELECT string_agg(action,',' ORDER BY id) FROM audit_logs WHERE target='$stack_key'")"
for expected in docker.stack.create docker.stack.version.create docker.stack.start docker.stack.rollback; do
  grep -q "$expected" <<<"$audit"
done

deployments="$(curl --fail --silent --show-error --cookie "$cookie_jar" "$base_url/api/docker/stacks/$stack_id/deployments?limit=100")"
python3 - "$deployments" <<'PY'
import json,sys
items=json.loads(sys.argv[1])["items"]
actions=[item["action"] for item in items]
for expected in ("create","start","rollback"):
    assert expected in actions, (expected,actions)
assert any(item["status"]=="failed" and item["attempt"]==2 for item in items)
assert all(item["status"] in ("succeeded","failed","cancelled") for item in items)
assert all("super-secret-e2e" not in item["output"]+item["errorMessage"] for item in items)
PY
echo 'stack smoke: queue/outbox lifecycle passed'

curl --fail --silent --show-error --cookie "$cookie_jar" -X DELETE "$base_url/api/docker/stacks/$stack_id" >/dev/null
stack_id=""
! docker ps -a --format '{{.Label "com.docker.compose.project"}}' | grep -qx "$stack_key"
echo "docker stack smoke passed: $stack_key"
trap - EXIT
rm -f "$cookie_jar"
