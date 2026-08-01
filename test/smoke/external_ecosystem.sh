#!/usr/bin/env bash
set -euo pipefail
trap 'echo "external ecosystem smoke failed at line $LINENO" >&2' ERR

base_url="${APP_BASE_URL:-http://127.0.0.1:8080}"
username="${SMOKE_USERNAME:-admin}"
password="${SMOKE_PASSWORD:-${REMOTEE_BOOTSTRAP_ADMIN_PASSWORD:?set SMOKE_PASSWORD or REMOTEE_BOOTSTRAP_ADMIN_PASSWORD}}"
network="${SMOKE_DOCKER_NETWORK:-remotee_local}"
postgres_container="${SMOKE_POSTGRES_CONTAINER:-remotee_local_postgres}"
database_user="${REMOTEE_DATABASE_USER:-tuandvm}"
database_name="${REMOTEE_DATABASE_NAME:-benzen-database}"
run_key="$(date +%H%M%S)-$$"
main_project_key="external-${run_key}"
other_project_key="external-other-${run_key}"
main_stack_key="p4main-${run_key}"
other_stack_key="p4other-${run_key}"
sink_name="remotee_external_sink_${run_key}"
sink_dir="$(mktemp -d)"
cookie_jar="$(mktemp)"
main_project_id=""; other_project_id=""; main_environment_id=""; other_environment_id=""
main_stack_id=""; other_stack_id=""; token_id=""; raw_token=""; webhook_id=""; integration_id=""

json_value() {
  python3 - "$1" "$2" <<'PY'
import json,sys
value=json.loads(sys.argv[1])
for part in sys.argv[2].split('.'):
    value=value[int(part)] if isinstance(value,list) else value[part]
print(value if not isinstance(value,(dict,list)) else json.dumps(value,separators=(',',':')))
PY
}

cookie_request() {
  local method="$1" path="$2" payload="${3:-}"
  local args=(--fail --silent --show-error --cookie "$cookie_jar" --cookie-jar "$cookie_jar" -X "$method")
  if [[ -n "$payload" ]]; then args+=(-H 'Content-Type: application/json' --data "$payload"); fi
  curl "${args[@]}" "$base_url$path"
}

token_request() {
  local method="$1" path="$2" payload="${3:-}" idempotency="${4:-}"
  local args=(--fail --silent --show-error -H "Authorization: Bearer $raw_token" -X "$method")
  if [[ -n "$idempotency" ]]; then args+=(-H "Idempotency-Key: $idempotency"); fi
  if [[ -n "$payload" ]]; then args+=(-H 'Content-Type: application/json' --data "$payload"); fi
  curl "${args[@]}" "$base_url$path"
}

cleanup() {
  set +e
  if [[ -n "$token_id" ]]; then cookie_request DELETE "/api/security/tokens/$token_id" >/dev/null 2>&1; fi
  for stack in "$main_stack_id" "$other_stack_id"; do
    [[ -n "$stack" ]] && cookie_request DELETE "/api/docker/stacks/$stack" >/dev/null 2>&1
  done
  docker rm -f "$sink_name" >/dev/null 2>&1 || true
  docker run --rm -v "$sink_dir:/data" alpine:3.22 sh -c 'rm -rf /data/* /data/.[!.]* /data/..?*' >/dev/null 2>&1 || true
  for key in "$main_stack_key" "$other_stack_key"; do
    docker run --rm -v "$PWD/local-data/stacks:/stacks" alpine:3.20 sh -c 'rm -rf -- "/stacks/$1"' sh "$key" >/dev/null 2>&1 || true
  done
  if [[ -n "$main_project_id" || -n "$other_project_id" ]]; then
    docker exec "$postgres_container" psql -v ON_ERROR_STOP=1 -U "$database_user" -d "$database_name" -c "DELETE FROM managed_projects WHERE id IN (NULLIF('${main_project_id:-}','')::bigint,NULLIF('${other_project_id:-}','')::bigint) AND project_key<>'default'" >/dev/null 2>&1 || true
  fi
  rm -rf "$sink_dir" "$cookie_jar"
}
trap cleanup EXIT

docker run -d --name "$sink_name" --network "$network" \
  -v "$PWD/test/smoke/automation_sink.py:/sink.py:ro" -v "$sink_dir:/data" \
  python:3.13-alpine python /sink.py >/dev/null
for _ in $(seq 1 30); do
  docker exec "$sink_name" wget -qO- http://127.0.0.1:8080/health >/dev/null 2>&1 && break
  sleep 1
done
docker exec "$sink_name" wget -qO- http://127.0.0.1:8080/health >/dev/null

login_payload="$(python3 - "$username" "$password" <<'PY'
import json,sys
print(json.dumps({'username':sys.argv[1],'password':sys.argv[2]}))
PY
)"
cookie_request POST /api/auth/login "$login_payload" >/dev/null
cookie_request POST /api/security/reauth "$(python3 - "$password" <<'PY'
import json,sys
print(json.dumps({'password':sys.argv[1]}))
PY
)" >/dev/null

scale="$(cookie_request GET /api/docker/scale)"
local_server_id="$(python3 - "$scale" <<'PY'
import json,sys
v=json.loads(sys.argv[1]); print(next(x['id'] for x in v['servers'] if x['key']=='local'))
PY
)"

create_project() {
  local key="$1"
  cookie_request POST /api/docker/projects "$(python3 - "$key" <<'PY'
import json,sys
print(json.dumps({'key':sys.argv[1],'name':sys.argv[1],'description':'Phase 4 external smoke','maxEnvironments':3,'maxResources':10,'maxPreviews':1}))
PY
)"
}
main_project="$(create_project "$main_project_key")"; main_project_id="$(json_value "$main_project" project.id)"
other_project="$(create_project "$other_project_key")"; other_project_id="$(json_value "$other_project" project.id)"
create_environment() {
  local project_id="$1" prefix="$2"
  cookie_request POST "/api/docker/projects/$project_id/environments" "$(python3 - "$prefix" <<'PY'
import json,sys
print(json.dumps({'key':'production','name':'Production','kind':'production','namingPrefix':sys.argv[1],'maxResources':10}))
PY
)"
}
main_environment="$(create_environment "$main_project_id" "p4main")"; main_environment_id="$(json_value "$main_environment" environment.id)"
other_environment="$(create_environment "$other_project_id" "p4other")"; other_environment_id="$(json_value "$other_environment" environment.id)"

create_stack() {
  local project_id="$1" environment_id="$2" key="$3"
  cookie_request POST /api/docker/stacks "$(python3 - "$project_id" "$environment_id" "$local_server_id" "$key" <<'PY'
import json,sys
compose='''services:\n  db:\n    image: postgres:16-alpine\n    environment:\n      POSTGRES_DB: appdb\n      POSTGRES_USER: appuser\n      POSTGRES_PASSWORD_FILE: /run/secrets/db_password\n    secrets:\n      - db_password\n    healthcheck:\n      test: ["CMD-SHELL", "pg_isready -U appuser -d appdb"]\n      interval: 2s\n      timeout: 2s\n      retries: 30\nsecrets:\n  db_password:\n    file: ./secrets/db_password\n'''
print(json.dumps({'projectId':int(sys.argv[1]),'environmentId':int(sys.argv[2]),'serverId':int(sys.argv[3]),'key':sys.argv[4],'name':sys.argv[4],'description':'External API smoke','composeYaml':compose,'environment':{},'secrets':{'db_password':'phase4-db-secret'},'note':'Phase 4 smoke','deploy':False}))
PY
)"
}
main_stack="$(create_stack "$main_project_id" "$main_environment_id" "$main_stack_key")"; main_stack_id="$(json_value "$main_stack" id)"
other_stack="$(create_stack "$other_project_id" "$other_environment_id" "$other_stack_key")"; other_stack_id="$(json_value "$other_stack" id)"

token_payload="$(python3 - "$main_project_id" <<'PY'
import json,sys
print(json.dumps({
 'name':'phase4 external token','expiresInDays':7,
 'scopes':['projects:read','stacks:read','deployments:read','deployments:write','webhooks:manage','integrations:manage','mcp:invoke'],
 'projectScopes':[{'id':int(sys.argv[1]),'role':'admin'}], 'stackScopes':[]
}))
PY
)"
token_response="$(cookie_request POST /api/security/tokens "$token_payload")"
token_id="$(json_value "$token_response" token.id)"; raw_token="$(json_value "$token_response" rawToken)"
[[ "$raw_token" == sm_* ]]

projects="$(token_request GET /api/v1/projects)"
python3 - "$projects" "$main_project_key" "$other_project_key" <<'PY'
import json,sys
v=json.loads(sys.argv[1]); assert v['apiVersion']=='v1'; keys={x['key'] for x in v['data']['items']}
assert sys.argv[2] in keys and sys.argv[3] not in keys, (keys,v)
PY
main_stacks="$(token_request GET "/api/v1/projects/$main_project_key/stacks")"
python3 - "$main_stacks" "$main_stack_key" <<'PY'
import json,sys
v=json.loads(sys.argv[1]); assert [x['key'] for x in v['data']['items']]==[sys.argv[2]], v
PY
hidden_status="$(curl --silent --output /dev/null --write-out '%{http_code}' -H "Authorization: Bearer $raw_token" "$base_url/api/v1/projects/$other_project_key/stacks/$other_stack_key")"
[[ "$hidden_status" = 404 ]]
legacy_status="$(curl --silent --output /dev/null --write-out '%{http_code}' -H "Authorization: Bearer $raw_token" "$base_url/api/docker/stacks")"
[[ "$legacy_status" = 401 || "$legacy_status" = 403 ]]
echo "phase4 smoke: resource-scoped token isolation passed"

webhook_secret="phase4-webhook-secret-${run_key}"
webhook_response="$(token_request POST "/api/v1/projects/$main_project_key/stacks/$main_stack_key/webhooks" "$(python3 - "$sink_name" "$webhook_secret" <<'PY'
import json,sys
print(json.dumps({'name':'Phase 4 hook','targetUrl':'http://'+sys.argv[1]+':8080/events','secret':sys.argv[2],'eventPatterns':['deployment.*'],'enabled':True}))
PY
)")"
webhook_id="$(json_value "$webhook_response" data.webhook.id)"
[[ "$(json_value "$webhook_response" data.secret)" = "$webhook_secret" ]]

integration_response="$(token_request POST "/api/v1/projects/$main_project_key/integrations" "$(python3 - "$sink_name" <<'PY'
import json,sys
print(json.dumps({'key':'smoke-s3','name':'Smoke S3','kind':'s3','config':{'endpoint':'http://'+sys.argv[1]+':8080','bucket':'backups','region':'us-east-1','forcePathStyle':True},'credentials':{'accessKey':'phase4-access','secretKey':'phase4-secret'},'enabled':True}))
PY
)")"
integration_id="$(json_value "$integration_response" data.id)"
python3 - "$integration_response" <<'PY'
import json,sys
text=sys.argv[1]; v=json.loads(text); assert v['data']['configured'] is True
assert 'phase4-secret' not in text and 'phase4-access' not in text, text
PY
cipher_length="$(docker exec "$postgres_container" psql -At -U "$database_user" -d "$database_name" -c "SELECT octet_length(credentials_cipher) FROM integration_profiles WHERE id=$integration_id")"
[[ "$cipher_length" -gt 20 ]]
echo "phase4 smoke: encrypted integration profile passed"

idempotency="phase4-rest-${run_key}"
deploy_one="$(token_request POST "/api/v1/projects/$main_project_key/stacks/$main_stack_key/deployments" '{"action":"start"}' "$idempotency")"
deploy_two="$(token_request POST "/api/v1/projects/$main_project_key/stacks/$main_stack_key/deployments" '{"action":"start"}' "$idempotency")"
deployment_id="$(json_value "$deploy_one" data.id)"
[[ "$deployment_id" = "$(json_value "$deploy_two" data.id)" ]]
for _ in $(seq 1 180); do
  status_response="$(token_request GET "/api/v1/projects/$main_project_key/deployments/$deployment_id")"
  deployment_status="$(json_value "$status_response" data.status)"
  [[ "$deployment_status" = succeeded ]] && break
  [[ "$deployment_status" = failed || "$deployment_status" = cancelled ]] && { echo "$status_response" >&2; exit 1; }
  sleep 1
done
[[ "$deployment_status" = succeeded ]]
echo "phase4 smoke: REST idempotency and deployment status passed"

backup_payload="$(python3 - "$integration_id" "$main_stack_key" <<'PY'
import json,sys
print(json.dumps({'storageProfileId':int(sys.argv[1]),'name':'Profile-backed PostgreSQL backup','engine':'postgres','serviceName':'db','networkName':sys.argv[2]+'_default','databaseName':'appdb','databaseUser':'appuser','passwordSecretName':'db_password','databaseHost':'db','databasePort':5432,'intervalMinutes':1440,'retentionCount':2,'destinationType':'s3','destination':{},'enabled':True}))
PY
)"
backup_schedule="$(cookie_request POST "/api/docker/stacks/$main_stack_id/automation/backups" "$backup_payload")"
backup_schedule_id="$(json_value "$backup_schedule" backupSchedule.id)"
cookie_request POST "/api/docker/stacks/$main_stack_id/automation/backups/$backup_schedule_id/run" '{}' >/dev/null
for _ in $(seq 1 240); do
  automation="$(cookie_request GET "/api/docker/stacks/$main_stack_id/automation")"
  backup_state="$(python3 - "$automation" "$backup_schedule_id" <<'PY'
import json,sys
v=json.loads(sys.argv[1]); wanted=int(sys.argv[2])
item=next((x for x in v.get('backupRuns',[]) if x.get('scheduleId')==wanted),None)
print(item.get('status','') if item else '')
PY
)"
  [[ "$backup_state" = succeeded ]] && break
  [[ "$backup_state" = failed ]] && { echo "$automation" >&2; exit 1; }
  sleep 1
done
[[ "$backup_state" = succeeded ]]
python3 - "$sink_dir/events.jsonl" <<'PY'
import json,sys
records=[json.loads(line) for line in open(sys.argv[1],encoding='utf-8') if line.strip()]
put=next(x for x in records if x.get('method')=='PUT')
assert put['bytes']>0 and 'Credential=phase4-access/' in put['authorization'], put
PY
echo "phase4 smoke: S3 profile-backed logical backup passed"

for _ in $(seq 1 90); do
  [[ -s "$sink_dir/events.jsonl" ]] && grep -q 'deployment.succeeded' "$sink_dir/events.jsonl" && break
  sleep 1
done
python3 - "$sink_dir/events.jsonl" "$webhook_secret" <<'PY'
import hashlib,hmac,json,sys
records=[json.loads(line) for line in open(sys.argv[1],encoding='utf-8') if line.strip()]
record=next(x for x in records if x.get('event')=='deployment.succeeded')
body=record['body'].encode(); expected='sha256='+hmac.new(sys.argv[2].encode(),body,hashlib.sha256).hexdigest()
assert hmac.compare_digest(record['signature'],expected), record
assert record['apiVersion']=='v1', record
payload=json.loads(record['body']); assert payload['apiVersion']=='v1' and payload['type']=='deployment.succeeded', payload
assert payload['project']['key'].startswith('external-'), payload
assert payload['stack']['key'].startswith('p4main-') and payload['environment']['key']=='production', payload
PY
echo "phase4 smoke: signed v1 webhook passed"

mcp() {
  curl --fail --silent --show-error -H "Authorization: Bearer $raw_token" -H 'Content-Type: application/json' -H 'MCP-Protocol-Version: 2025-11-25' --data "$1" "$base_url/api/mcp/v1"
}
initialize="$(mcp '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"smoke","version":"1"}}}')"
[[ "$(json_value "$initialize" result.protocolVersion)" = 2025-11-25 ]]
tools="$(mcp '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}')"
python3 - "$tools" <<'PY'
import json,sys
v=json.loads(sys.argv[1]); names={x['name'] for x in v['result']['tools']}
assert names=={'list_projects','list_stacks','get_stack','list_deployments','get_deployment','deploy_stack','cancel_deployment'}, names
assert not any(any(word in name for word in ('shell','terminal','exec','docker','secret','ssh')) for name in names)
PY
mcp_key="phase4-mcp-${run_key}"
mcp_payload="$(python3 - "$main_project_key" "$main_stack_key" "$mcp_key" <<'PY'
import json,sys
print(json.dumps({'jsonrpc':'2.0','id':3,'method':'tools/call','params':{'name':'deploy_stack','arguments':{'projectKey':sys.argv[1],'stackKey':sys.argv[2],'action':'start','idempotencyKey':sys.argv[3]}}}))
PY
)"
mcp_one="$(mcp "$mcp_payload")"; mcp_two="$(mcp "$mcp_payload")"
mcp_id_one="$(json_value "$mcp_one" result.structuredContent.deployment.id)"; mcp_id_two="$(json_value "$mcp_two" result.structuredContent.deployment.id)"
[[ "$mcp_id_one" = "$mcp_id_two" ]]
[[ "$(json_value "$mcp_two" result.structuredContent.reused)" = True ]]
echo "phase4 smoke: safe MCP allowlist and idempotency passed"

request_count="$(docker exec "$postgres_container" psql -At -U "$database_user" -d "$database_name" -c "SELECT COUNT(*) FROM external_api_requests WHERE token_id=$token_id AND project_id=$main_project_id")"
[[ "$request_count" -ge 4 ]]
printf 'external ecosystem smoke passed: project=%s stack=%s token=%s deployment=%s webhook=%s integration=%s mcp_deployment=%s\n' "$main_project_id" "$main_stack_id" "$token_id" "$deployment_id" "$webhook_id" "$integration_id" "$mcp_id_one"
