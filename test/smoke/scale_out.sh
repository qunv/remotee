#!/usr/bin/env bash
set -euo pipefail
trap 'echo "scale-out smoke failed at line $LINENO" >&2' ERR

base_url="${APP_BASE_URL:-http://127.0.0.1:8080}"
admin_username="${SMOKE_USERNAME:-admin}"
admin_password="${SMOKE_PASSWORD:-${REMOTEE_BOOTSTRAP_ADMIN_PASSWORD:?set SMOKE_PASSWORD or REMOTEE_BOOTSTRAP_ADMIN_PASSWORD}}"
agent_token="${REMOTEE_AGENT_TOKEN:?set REMOTEE_AGENT_TOKEN}"
postgres_container="${SMOKE_POSTGRES_CONTAINER:-remotee_local_postgres}"
database_user="${REMOTEE_DATABASE_USER:-tuandvm}"
database_name="${REMOTEE_DATABASE_NAME:-benzen-database}"
run_key="$(date +%H%M%S)-$$"
project_key="phase3-${run_key}"
prefix="p3${RANDOM}"
agent_key="agent-${run_key}"
operator_username="p3op${RANDOM}$$"
operator_password="phase3-operator-password"
admin_cookie="$(mktemp)"
operator_cookie="$(mktemp)"
project_id=""; environment_id=""; agent_id=""; operator_id=""
agent_stack_id=""; terminal_stack_id=""; preview_stack_id=""

json_value() {
  python3 - "$1" "$2" <<'PY'
import json,sys
value=json.loads(sys.argv[1])
for part in sys.argv[2].split('.'):
    value=value[int(part)] if isinstance(value,list) else value[part]
print(value if not isinstance(value,(dict,list)) else json.dumps(value,separators=(',',':')))
PY
}

request() {
  local cookie="$1" method="$2" path="$3" payload="${4:-}"
  local args=(--fail --silent --show-error --cookie "$cookie" --cookie-jar "$cookie" -X "$method")
  if [[ -n "$payload" ]]; then args+=(-H 'Content-Type: application/json' --data "$payload"); fi
  curl "${args[@]}" "$base_url$path"
}

reauth_admin() { request "$admin_cookie" POST /api/security/reauth "$(printf '{"password":%s}' "$(python3 -c 'import json,sys;print(json.dumps(sys.argv[1]))' "$admin_password")")" >/dev/null; }

wait_deployment() {
  local stack="$1" deployment="$2" response state
  for _ in $(seq 1 300); do
    response="$(request "$admin_cookie" GET "/api/docker/stacks/$stack/deployments?limit=100")"
    state="$(python3 - "$response" "$deployment" <<'PY'
import json,sys
value=json.loads(sys.argv[1]); wanted=int(sys.argv[2])
item=next((x for x in value.get('items',[]) if x.get('id')==wanted),None)
if item and item.get('status') in ('succeeded','failed','cancelled'):
 print(json.dumps(item,separators=(',',':')))
PY
)"
    if [[ -n "$state" ]]; then
      [[ "$(json_value "$state" status)" = succeeded ]] || { echo "deployment failed: $state" >&2; return 1; }
      return 0
    fi
    sleep 1
  done
  echo "deployment $deployment did not finish" >&2; return 1
}

wait_server_healthy() {
  for _ in $(seq 1 90); do
    local scale status
    scale="$(request "$admin_cookie" GET /api/docker/scale)"
    status="$(python3 - "$scale" "$agent_id" <<'PY'
import json,sys
value=json.loads(sys.argv[1]); wanted=int(sys.argv[2])
item=next((x for x in value.get('servers',[]) if x.get('id')==wanted),{})
print(item.get('healthStatus',''))
PY
)"
    [[ "$status" = healthy ]] && return 0
    sleep 1
  done
  echo "agent target did not become healthy" >&2; return 1
}

wait_preview_status() {
  local expected="$1" timeout="$2" response status
  for _ in $(seq 1 "$timeout"); do
    response="$(request "$admin_cookie" GET "/api/docker/stacks/$preview_stack_id/previews")"
    status="$(python3 - "$response" <<'PY'
import json,sys
items=json.loads(sys.argv[1]).get('items',[])
print(items[0].get('status','') if items else '')
PY
)"
    if [[ "$status" = "$expected" ]]; then printf '%s\n' "$response"; return 0; fi
    if [[ "$status" = failed && "$expected" != failed ]]; then echo "preview failed: $response" >&2; return 1; fi
    sleep 1
  done
  echo "preview did not reach $expected: ${response:-no response}" >&2; return 1
}

signed_preview_event() {
  local hook_path="$1" secret="$2" body="$3"
  local signature
  signature="$(python3 - "$secret" "$body" <<'PY'
import hashlib,hmac,sys
print('sha256='+hmac.new(sys.argv[1].encode(),sys.argv[2].encode(),hashlib.sha256).hexdigest())
PY
)"
  curl --fail --silent --show-error -H 'Content-Type: application/json' -H "X-Remotee-Signature: $signature" --data "$body" "$base_url$hook_path"
}

cleanup() {
  set +e
  reauth_admin >/dev/null 2>&1
  if [[ -n "$preview_stack_id" ]]; then
    request "$admin_cookie" DELETE "/api/docker/stacks/$preview_stack_id" >/dev/null 2>&1
  fi
  for stack in "$terminal_stack_id" "$agent_stack_id"; do
    [[ -n "$stack" ]] && request "$admin_cookie" DELETE "/api/docker/stacks/$stack" >/dev/null 2>&1
  done
  [[ -n "$agent_id" ]] && request "$admin_cookie" DELETE "/api/docker/servers/$agent_id" >/dev/null 2>&1
  [[ -n "$operator_id" ]] && request "$admin_cookie" DELETE "/api/users/$operator_id" >/dev/null 2>&1
  if [[ -n "$project_id" ]]; then
    docker exec "$postgres_container" psql -v ON_ERROR_STOP=1 -U "$database_user" -d "$database_name" -c "DELETE FROM managed_projects WHERE id=$project_id AND project_key<>'default'" >/dev/null 2>&1
  fi
  docker ps -aq --filter "label=com.docker.compose.project=${prefix}-agent" --filter "label=com.docker.compose.project=${prefix}-terminal" | xargs -r docker rm -f >/dev/null 2>&1
  docker run --rm -v "$PWD/local-data/stacks:/stacks" alpine:3.20 sh -c 'for key in "$@"; do [ -n "$key" ] && rm -rf -- "/stacks/$key" "/stacks/${key}-pr-"*; done' sh "${terminal_stack_key:-}" "${preview_base_key:-}" >/dev/null 2>&1 || true
  docker run --rm -v "$PWD/local-data/agent-stacks:/stacks" alpine:3.20 sh -c '[ -n "$1" ] && rm -rf -- "/stacks/$1"' sh "${agent_stack_key:-}" >/dev/null 2>&1 || true
  rm -f "$admin_cookie" "$operator_cookie"
}
trap cleanup EXIT

login_payload="$(python3 - "$admin_username" "$admin_password" <<'PY'
import json,sys
print(json.dumps({'username':sys.argv[1],'password':sys.argv[2]}))
PY
)"
admin_login="$(request "$admin_cookie" POST /api/auth/login "$login_payload")"
admin_id="$(json_value "$admin_login" user.id)"
reauth_admin

scale="$(request "$admin_cookie" GET /api/docker/scale)"
default_project_id="$(python3 - "$scale" <<'PY'
import json,sys
v=json.loads(sys.argv[1]); print(next(x['id'] for x in v['projects'] if x['key']=='default'))
PY
)"
default_environment_id="$(python3 - "$scale" <<'PY'
import json,sys
v=json.loads(sys.argv[1]); print(next(x['id'] for x in v['environments'] if x['projectKey']=='default' and x['key']=='production'))
PY
)"
local_server_id="$(python3 - "$scale" <<'PY'
import json,sys
v=json.loads(sys.argv[1]); print(next(x['id'] for x in v['servers'] if x['key']=='local'))
PY
)"

project="$(request "$admin_cookie" POST /api/docker/projects "$(python3 - "$project_key" <<'PY'
import json,sys
print(json.dumps({'key':sys.argv[1],'name':'Phase 3 smoke','description':'Scale-out smoke project','maxEnvironments':5,'maxResources':20,'maxPreviews':2}))
PY
)")"
project_id="$(json_value "$project" project.id)"
sole_admin_downgrade="$(curl --silent --output /dev/null --write-out '%{http_code}' --cookie "$admin_cookie" -X PUT -H 'Content-Type: application/json' --data "{\"userId\":$admin_id,\"role\":\"viewer\"}" "$base_url/api/docker/projects/$project_id/members")"
sole_admin_delete="$(curl --silent --output /dev/null --write-out '%{http_code}' --cookie "$admin_cookie" -X DELETE "$base_url/api/docker/projects/$project_id/members/$admin_id")"
[[ "$sole_admin_downgrade" = 409 && "$sole_admin_delete" = 409 ]]
echo "phase3 smoke: final project admin guard passed"
environment="$(request "$admin_cookie" POST "/api/docker/projects/$project_id/environments" "$(python3 - "$prefix" <<'PY'
import json,sys
print(json.dumps({'key':'staging','name':'Staging','kind':'staging','namingPrefix':sys.argv[1],'maxResources':10}))
PY
)")"
environment_id="$(json_value "$environment" environment.id)"

operator="$(request "$admin_cookie" POST /api/users "$(python3 - "$operator_username" "$operator_password" <<'PY'
import json,sys
print(json.dumps({'username':sys.argv[1],'displayName':'Phase 3 Operator','password':sys.argv[2],'role':'viewer','active':True,'dateOfBirth':'','hometown':'','description':'','education':'','siteKeys':[]}))
PY
)")"
operator_id="$(json_value "$operator" user.id)"
request "$admin_cookie" PUT "/api/docker/projects/$project_id/members" "$(printf '{"userId":%s,"role":"operator"}' "$operator_id")" >/dev/null

agent="$(request "$admin_cookie" POST /api/docker/servers "$(python3 - "$agent_key" "$agent_token" <<'PY'
import json,sys
print(json.dumps({'key':sys.argv[1],'name':'Phase 3 Agent','endpoint':'http://agent:8090','agentToken':sys.argv[2],'enabled':True,'concurrencyLimit':2,'timeoutSeconds':120}))
PY
)")"
agent_id="$(json_value "$agent" server.id)"
wait_server_healthy
echo "phase3 smoke: agent healthy"

agent_stack_key="${prefix}-agent"
agent_stack="$(request "$admin_cookie" POST /api/docker/stacks "$(python3 - "$project_id" "$environment_id" "$agent_id" "$agent_stack_key" <<'PY'
import json,sys
compose='''services:\n  web:\n    image: nginx:1.27-alpine\n'''
print(json.dumps({'projectId':int(sys.argv[1]),'environmentId':int(sys.argv[2]),'serverId':int(sys.argv[3]),'key':sys.argv[4],'name':'Agent workload','description':'Remote target smoke','composeYaml':compose,'environment':{},'secrets':{},'note':'Phase 3 agent smoke','deploy':True}))
PY
)")"
agent_stack_id="$(json_value "$agent_stack" id)"
wait_deployment "$agent_stack_id" "$(json_value "$agent_stack" deploymentId)"
echo "phase3 smoke: remote deployment passed"
agent_detail="$(request "$admin_cookie" GET "/api/docker/stacks/$agent_stack_id")"
[[ "$(json_value "$agent_detail" scope.serverType)" = agent ]]
python3 - "$agent_detail" <<'PY'
import json,sys
v=json.loads(sys.argv[1]); assert any(str(x.get('State','')).lower()=='running' for x in v.get('services',[])), v
PY

# Local stack used for resource isolation and terminal.
terminal_stack_key="${prefix}-terminal"
terminal_stack="$(request "$admin_cookie" POST /api/docker/stacks "$(python3 - "$default_project_id" "$default_environment_id" "$local_server_id" "$terminal_stack_key" <<'PY'
import json,sys
compose='''services:\n  shell:\n    image: alpine:3.20\n    command: ["sh", "-c", "while true; do sleep 3600; done"]\n'''
print(json.dumps({'projectId':int(sys.argv[1]),'environmentId':int(sys.argv[2]),'serverId':int(sys.argv[3]),'key':sys.argv[4],'name':'Terminal workload','description':'Terminal smoke','composeYaml':compose,'environment':{},'secrets':{},'note':'Phase 3 terminal smoke','deploy':True}))
PY
)")"
terminal_stack_id="$(json_value "$terminal_stack" id)"
wait_deployment "$terminal_stack_id" "$(json_value "$terminal_stack" deploymentId)"

# Global viewer with project operator role sees/operates only the assigned project.
operator_login="$(python3 - "$operator_username" "$operator_password" <<'PY'
import json,sys
print(json.dumps({'username':sys.argv[1],'password':sys.argv[2]}))
PY
)"
request "$operator_cookie" POST /api/auth/login "$operator_login" >/dev/null
request "$operator_cookie" POST /api/security/reauth "$(python3 - "$operator_password" <<'PY'
import json,sys
print(json.dumps({'password':sys.argv[1]}))
PY
)" >/dev/null
operator_stacks="$(request "$operator_cookie" GET /api/docker/stacks)"
python3 - "$operator_stacks" "$agent_stack_id" <<'PY'
import json,sys
v=json.loads(sys.argv[1]); wanted=int(sys.argv[2]); ids={x['id'] for x in v.get('items',[])}
assert ids=={wanted}, (ids,wanted,v)
assert v.get('canOperate') is True
PY
hidden_status="$(curl --silent --output /dev/null --write-out '%{http_code}' --cookie "$operator_cookie" "$base_url/api/docker/stacks/$terminal_stack_id")"
[[ "$hidden_status" = 404 ]]
request "$operator_cookie" POST "/api/docker/stacks/$agent_stack_id/actions/restart" '{}' >/dev/null
echo "phase3 smoke: scoped RBAC passed"

# One-time, audited WebSocket terminal.
capability="$(request "$admin_cookie" POST "/api/docker/stacks/$terminal_stack_id/terminal-capabilities" '{"serviceName":"shell","command":["sh"]}')"
ws_path="$(json_value "$capability" websocketPath)"
go run ./test/smoke/terminal_client.go "${base_url/http:/ws:}$ws_path" | grep -q 'phase3-terminal-ok'
second_status="$(curl --silent --output /dev/null --write-out '%{http_code}' "$base_url$ws_path")"
[[ "$second_status" = 401 || "$second_status" = 404 || "$second_status" = 400 ]]
for _ in $(seq 1 30); do
  terminal_state="$(docker exec "$postgres_container" psql -At -U "$database_user" -d "$database_name" -c "SELECT status||'|'||bytes_from_client||'|'||bytes_to_client FROM terminal_sessions WHERE stack_id=$terminal_stack_id ORDER BY started_at DESC LIMIT 1")"
  [[ "$terminal_state" == closed\|* || "$terminal_state" == failed\|* ]] && break
  sleep 1
done
python3 - "$terminal_state" <<'PY'
import sys
status,received,sent=sys.argv[1].split('|')
assert status=='closed', sys.argv[1]
assert int(received)>0 and int(sent)>0, sys.argv[1]
PY
echo "phase3 smoke: one-time terminal passed"
audit_scope="$(docker exec "$postgres_container" psql -At -U "$database_user" -d "$database_name" -c "SELECT (details->>'projectId')||'|'||(details->>'environmentId')||'|'||(details->>'serverId') FROM audit_logs WHERE action='docker.stack.create' AND target='$agent_stack_key' ORDER BY created_at DESC LIMIT 1")"
[[ "$audit_scope" = "$project_id|$environment_id|$agent_id" ]]
terminal_audit_scope="$(docker exec "$postgres_container" psql -At -U "$database_user" -d "$database_name" -c "SELECT (details->>'projectId')||'|'||(details->>'environmentId')||'|'||(details->>'serverId') FROM audit_logs WHERE action='docker.stack.terminal.stop' AND details->>'stackId'='$terminal_stack_id' ORDER BY created_at DESC LIMIT 1")"
[[ "$terminal_audit_scope" = "$default_project_id|$default_environment_id|$local_server_id" ]]
echo "phase3 smoke: audit resource scope passed"

# Revision-pinned preview lifecycle and cleanup.
preview_base_key="phase3-preview-${run_key}"
preview_port=$((24000 + RANDOM % 3000))
preview_stack="$(request "$admin_cookie" POST /api/docker/stacks "$(python3 - "$default_project_id" "$default_environment_id" "$local_server_id" "$preview_base_key" "$preview_port" <<'PY'
import json,sys
compose='''services:\n  app:\n    image: node:22-alpine\n    command: ["sh", "-c", "while true; do sleep 3600; done"]\n    ports:\n      - "${PREVIEW_PORT:-%s}:3000"\n''' % sys.argv[5]
print(json.dumps({'projectId':int(sys.argv[1]),'environmentId':int(sys.argv[2]),'serverId':int(sys.argv[3]),'key':sys.argv[4],'name':'Preview base','description':'Preview smoke','composeYaml':compose,'environment':{'PREVIEW_PORT':sys.argv[5]},'secrets':{},'note':'Phase 3 preview smoke','deploy':False}))
PY
)")"
preview_stack_id="$(json_value "$preview_stack" id)"
request "$admin_cookie" PUT "/api/docker/stacks/$preview_stack_id/automation/source" "$(python3 - "$preview_stack_id" <<'PY'
import json,sys
print(json.dumps({'repositoryUrl':'https://github.com/docker/welcome-to-docker.git','branch':'main','composePath':'compose.yaml','enabled':True,'buildEnabled':True,'dockerfilePath':'Dockerfile','buildContext':'.','buildService':'app','imageRepository':'remotee/phase3-preview-'+sys.argv[1],'registryUsername':'','registryPassword':''}))
PY
)" >/dev/null
policy="$(request "$admin_cookie" PUT "/api/docker/stacks/$preview_stack_id/previews/policy" '{"enabled":true,"provider":"generic","domainSuffix":"","serviceName":"app","targetPort":3000,"publishedPortEnv":"PREVIEW_PORT","ttlMinutes":10,"maxPreviews":1,"allowForks":false,"secretPolicy":"none","callbackUrl":""}')"
hook_path="$(json_value "$policy" hookPath)"; webhook_secret="$(json_value "$policy" webhookSecret)"
revision="$(git ls-remote https://github.com/docker/welcome-to-docker.git HEAD | awk 'NR==1{print $1}')"
open_body="$(python3 - "$run_key" "$revision" <<'PY'
import json,sys
print(json.dumps({'action':'open','externalId':'smoke-'+sys.argv[1],'revision':sys.argv[2],'sourceNamespace':'docker/welcome-to-docker','forked':False},separators=(',',':')))
PY
)"
signed_preview_event "$hook_path" "$webhook_secret" "$open_body" >/dev/null
echo "phase3 smoke: preview queued"
preview_ready="$(wait_preview_status ready 900)"
echo "phase3 smoke: preview ready"
preview_child_id="$(json_value "$preview_ready" items.0.stackId)"
preview_environment_id="$(json_value "$preview_ready" items.0.environmentId)"
close_body="$(python3 - "$run_key" <<'PY'
import json,sys
print(json.dumps({'action':'close','externalId':'smoke-'+sys.argv[1],'revision':'','sourceNamespace':'docker/welcome-to-docker','forked':False},separators=(',',':')))
PY
)"
signed_preview_event "$hook_path" "$webhook_secret" "$close_body" >/dev/null
wait_preview_status closed 300 >/dev/null
echo "phase3 smoke: preview closed"
remaining="$(docker exec "$postgres_container" psql -At -U "$database_user" -d "$database_name" -c "SELECT (SELECT COUNT(*) FROM docker_stacks WHERE id=$preview_child_id),(SELECT COUNT(*) FROM managed_environments WHERE id=$preview_environment_id)")"
[[ "$remaining" = '0|0' ]]

printf 'scale-out smoke passed: project=%s agent_stack=%s terminal_stack=%s preview_base=%s revision=%s\n' "$project_id" "$agent_stack_id" "$terminal_stack_id" "$preview_stack_id" "${revision:0:12}"
