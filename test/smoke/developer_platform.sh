#!/usr/bin/env bash
set -euo pipefail

base_url="${APP_BASE_URL:-http://127.0.0.1:8080}"
username="${SMOKE_USERNAME:-admin}"
password="${SMOKE_PASSWORD:-${REMOTEE_BOOTSTRAP_ADMIN_PASSWORD:?set SMOKE_PASSWORD or REMOTEE_BOOTSTRAP_ADMIN_PASSWORD}}"
cookie_jar="$(mktemp)"
stack_key="remotee-dev-$(date +%H%M%S)-$$"
stack_id=""
nginx_port=$((20000 + RANDOM % 8000))
edge_http_port=$((30000 + RANDOM % 1000))
edge_https_port=$((32000 + RANDOM % 1000))

cleanup() {
  if [[ -n "$stack_id" ]]; then
    developer="$(curl -sS --cookie "$cookie_jar" "$base_url/api/docker/stacks/$stack_id/developer" 2>/dev/null || true)"
    python3 - "$developer" <<'PY' | while read -r run_id; do
import json,sys
try:
    value=json.loads(sys.argv[1])
    for item in value.get("taskRuns",[]):
        if item.get("status") in ("queued","running"):
            print(item["id"])
except Exception:
    pass
PY
      curl -sS --cookie "$cookie_jar" -X POST "$base_url/api/docker/stacks/$stack_id/developer/task-runs/$run_id/cancel" >/dev/null 2>&1 || true
    done
    deployments="$(curl -sS --cookie "$cookie_jar" "$base_url/api/docker/stacks/$stack_id/deployments?limit=100" 2>/dev/null || true)"
    python3 - "$deployments" <<'PY' | while read -r deployment_id; do
import json,sys
try:
    value=json.loads(sys.argv[1])
    for item in value.get("items",[]):
        if item.get("status") in ("queued","running"):
            print(item["id"])
except Exception:
    pass
PY
      curl -sS --cookie "$cookie_jar" -X POST "$base_url/api/docker/stacks/$stack_id/deployments/$deployment_id/cancel" >/dev/null 2>&1 || true
    done
    sleep 1
    curl -sS --cookie "$cookie_jar" -X DELETE "$base_url/api/docker/stacks/$stack_id" >/dev/null 2>&1 || true
  fi
  docker ps -aq --filter 'label=com.docker.compose.project=remotee-edge' | xargs -r docker rm -f >/dev/null 2>&1 || true
  docker network rm remotee-edge_default >/dev/null 2>&1 || true
  docker volume rm remotee-edge_caddy_data remotee-edge_caddy_config >/dev/null 2>&1 || true
  docker run --rm -v "$PWD/local-data/stacks:/stacks" alpine:3.20 sh -c 'rm -rf /stacks/remotee-edge' >/dev/null 2>&1 || true
  docker run --rm -v "$PWD/local-data/stacks:/stacks" alpine:3.20 sh -c 'rm -rf -- "/stacks/$1"' sh "$stack_key" >/dev/null 2>&1 || true
  rm -f "$cookie_jar"
}
trap cleanup EXIT

json_post() {
  local path="$1" payload="$2"
  curl --fail --silent --show-error --cookie "$cookie_jar" --cookie-jar "$cookie_jar" \
    -H 'Content-Type: application/json' --data "$payload" "$base_url$path"
}

json_put() {
  local path="$1" payload="$2"
  curl --fail --silent --show-error --cookie "$cookie_jar" --cookie-jar "$cookie_jar" \
    -H 'Content-Type: application/json' -X PUT --data "$payload" "$base_url$path"
}

wait_deployment() {
  local deployment_id="$1" response item
  for _ in $(seq 1 240); do
    response="$(curl --fail --silent --show-error --cookie "$cookie_jar" "$base_url/api/docker/stacks/$stack_id/deployments?limit=100")"
    item="$(python3 - "$deployment_id" "$response" <<'PY'
import json,sys
wanted=int(sys.argv[1]); value=json.loads(sys.argv[2])
item=next((item for item in value.get("items",[]) if item.get("id")==wanted),None)
if item and item.get("status") in ("succeeded","failed","cancelled"):
    print(json.dumps(item,separators=(",",":")))
PY
)"
    if [[ -n "$item" ]]; then printf '%s\n' "$item"; return 0; fi
    sleep 1
  done
  echo "deployment $deployment_id did not finish" >&2
  return 1
}

wait_developer() {
  local expression="$1" label="$2" response
  for _ in $(seq 1 180); do
    response="$(curl --fail --silent --show-error --cookie "$cookie_jar" "$base_url/api/docker/stacks/$stack_id/developer")"
    if python3 - "$response" "$expression" <<'PY'
import json,sys
value=json.loads(sys.argv[1])
if not eval(sys.argv[2], {"__builtins__":{}}, {"value":value,"any":any,"all":all,"len":len,"next":next}):
    raise SystemExit(1)
PY
    then printf '%s\n' "$response"; return 0; fi
    sleep 1
  done
  echo "developer condition did not become true: $label" >&2
  return 1
}

curl --fail --silent --show-error --cookie-jar "$cookie_jar" -H 'Content-Type: application/json' \
  --data "$(python3 -c 'import json,sys; print(json.dumps({"username":sys.argv[1],"password":sys.argv[2]}))' "$username" "$password")" \
  "$base_url/api/auth/login" >/dev/null
json_post /api/security/reauth "$(python3 -c 'import json,sys; print(json.dumps({"password":sys.argv[1]}))' "$password")" >/dev/null

catalog="$(curl --fail --silent --show-error --cookie "$cookie_jar" "$base_url/api/docker/catalog")"
python3 - "$catalog" <<'PY'
import json,sys
value=json.loads(sys.argv[1])
assert value["version"] == 1
assert len(value["items"]) >= 10
assert any(item["slug"] == "nginx" and item["environment"].get("NGINX_PORT") for item in value["items"])
PY
echo 'developer smoke: catalog metadata passed'
install_payload="$(python3 - "$stack_key" "$nginx_port" <<'PY'
import json,sys
print(json.dumps({"key":sys.argv[1],"name":"Remotee Developer Platform E2E","description":"phase two smoke","environment":{"NGINX_PORT":sys.argv[2]},"deploy":True}))
PY
)"
installed="$(json_post /api/docker/catalog/nginx/install "$install_payload")"
read -r stack_id deployment_id <<<"$(python3 -c 'import json,sys; v=json.load(sys.stdin); assert v["ok"] and v["queued"] and v["template"]["slug"]=="nginx"; print(v["id"],v["deploymentId"])' <<<"$installed")"
created="$(wait_deployment "$deployment_id")"
python3 -c 'import json,sys; assert json.loads(sys.argv[1])["status"]=="succeeded"' "$created"
echo 'developer smoke: catalog deployment passed'
detail="$(curl --fail --silent --show-error --cookie "$cookie_jar" "$base_url/api/docker/stacks/$stack_id")"
python3 - "$detail" "$nginx_port" <<'PY'
import json,sys
value=json.loads(sys.argv[1])
assert value["catalog"] == {"slug":"nginx","version":"1.27"}
ports=value["config"]["services"]["nginx"]["ports"]
assert value["environment"]["NGINX_PORT"] == sys.argv[2]
assert ports == ["${NGINX_PORT:-8080}:80"], ports
PY
echo "developer smoke: catalog install/pin passed stack=$stack_id"

invalid_task_status="$(curl -sS -o /tmp/remotee-invalid-task.json -w '%{http_code}' --cookie "$cookie_jar" -H 'Content-Type: application/json' --data '{"name":"Invalid service task","serviceName":"missing","command":["true"],"cronExpression":"0 * * * *","timezone":"UTC","timeoutSeconds":30,"enabled":true}' "$base_url/api/docker/stacks/$stack_id/developer/tasks")"
test "$invalid_task_status" = 400

task_payload='{"name":"Echo task","serviceName":"nginx","command":["sh","-c","echo developer-task-ok"],"cronExpression":"*/5 * * * *","timezone":"UTC","timeoutSeconds":30,"enabled":true}'
task_created="$(json_post "/api/docker/stacks/$stack_id/developer/tasks" "$task_payload")"
task_id="$(python3 -c 'import json,sys; v=json.load(sys.stdin); assert v["ok"]; print(v["task"]["id"])' <<<"$task_created")"
task_run="$(json_post "/api/docker/stacks/$stack_id/developer/tasks/$task_id/run" '{}')"
task_run_id="$(python3 -c 'import json,sys; v=json.load(sys.stdin); print(v["run"]["id"])' <<<"$task_run")"
task_done="$(wait_developer "any(item['id']==$task_run_id and item['status']=='succeeded' and 'developer-task-ok' in item['output'] for item in value['taskRuns'])" 'echo task succeeds')"
python3 -c 'import json,sys; v=json.loads(sys.argv[1]); item=next(x for x in v["taskRuns"] if x["id"]==int(sys.argv[2])); assert item["exitCode"]==0' "$task_done" "$task_run_id"
echo 'developer smoke: scheduled task execution/output passed'

cancel_task_payload='{"name":"Cancelable task","serviceName":"nginx","command":["sh","-c","sleep 120"],"cronExpression":"0 0 * * *","timezone":"UTC","timeoutSeconds":180,"enabled":true}'
cancel_task="$(json_post "/api/docker/stacks/$stack_id/developer/tasks" "$cancel_task_payload")"
cancel_task_id="$(python3 -c 'import json,sys; print(json.load(sys.stdin)["task"]["id"])' <<<"$cancel_task")"
cancel_run="$(json_post "/api/docker/stacks/$stack_id/developer/tasks/$cancel_task_id/run" '{}')"
cancel_run_id="$(python3 -c 'import json,sys; print(json.load(sys.stdin)["run"]["id"])' <<<"$cancel_run")"
running="$(wait_developer "any(item['id']==$cancel_run_id and item['status']=='running' for item in value['taskRuns'])" 'cancelable task starts')"
active_run_status="$(curl -sS -o /tmp/remotee-active-run.json -w '%{http_code}' --cookie "$cookie_jar" -H 'Content-Type: application/json' --data '{}' "$base_url/api/docker/stacks/$stack_id/developer/tasks/$cancel_task_id/run")"
test "$active_run_status" = 409
active_update_status="$(curl -sS -o /tmp/remotee-active-update.json -w '%{http_code}' --cookie "$cookie_jar" -H 'Content-Type: application/json' -X PUT --data "$cancel_task_payload" "$base_url/api/docker/stacks/$stack_id/developer/tasks/$cancel_task_id")"
test "$active_update_status" = 409
active_delete_status="$(curl -sS -o /tmp/remotee-active-delete.json -w '%{http_code}' --cookie "$cookie_jar" -X DELETE "$base_url/api/docker/stacks/$stack_id/developer/tasks/$cancel_task_id")"
test "$active_delete_status" = 409
curl --fail --silent --show-error --cookie "$cookie_jar" -X POST "$base_url/api/docker/stacks/$stack_id/developer/task-runs/$cancel_run_id/cancel" >/dev/null
cancelled="$(wait_developer "any(item['id']==$cancel_run_id and item['status']=='cancelled' for item in value['taskRuns'])" 'task is cancelled')"
container_id="$(python3 -c 'import json,sys; v=json.loads(sys.argv[1]); print(next(x for x in v["taskRuns"] if x["id"]==int(sys.argv[2]))["containerId"])' "$cancelled" "$cancel_run_id")"
if docker top "$container_id" 2>/dev/null | grep -q 'sleep 120'; then echo 'cancelled task process is still running' >&2; exit 1; fi
echo 'developer smoke: running task cancellation terminated process'

source_payload="$(python3 - <<'PY'
import json
print(json.dumps({"repositoryUrl":"https://example.com/missing.git","branch":"main","composePath":"compose.yaml","enabled":True,"buildEnabled":True,"dockerfilePath":"Dockerfile","buildContext":".","buildService":"nginx","imageRepository":"remotee/smoke-build","registryUsername":"","registryPassword":""}))
PY
)"
source_saved="$(json_put "/api/docker/stacks/$stack_id/automation/source" "$source_payload")"
read -r hook_path hook_secret <<<"$(python3 -c 'import json,sys; v=json.load(sys.stdin); print(v["hookPath"],v["webhookSecret"])' <<<"$source_saved")"
revision='abcdef0123456789abcdef0123456789abcdef01'
git_payload="$(python3 - "$revision" <<'PY'
import json,sys
print(json.dumps({"ref":"refs/heads/main","after":sys.argv[1],"head_commit":{"id":sys.argv[1],"message":"phase two build","author":{"name":"Smoke Bot"}}},separators=(",",":")))
PY
)"
signature="$(python3 - "$hook_secret" "$git_payload" <<'PY'
import hashlib,hmac,sys
print('sha256='+hmac.new(sys.argv[1].encode(),sys.argv[2].encode(),hashlib.sha256).hexdigest())
PY
)"
build_one="$(curl --fail --silent --show-error -H 'Content-Type: application/json' -H "X-Remotee-Signature: $signature" --data "$git_payload" "$base_url$hook_path")"
build_two="$(curl --fail --silent --show-error -H 'Content-Type: application/json' -H "X-Remotee-Signature: $signature" --data "$git_payload" "$base_url$hook_path")"
read -r build_id duplicate_id reused <<<"$(python3 - "$build_one" "$build_two" <<'PY'
import json,sys
one,two=map(json.loads,sys.argv[1:]); assert one["ok"] and two["ok"]
print(one["buildRunId"],two["buildRunId"],str(two["reused"]).lower())
PY
)"
test "$build_id" = "$duplicate_id"; test "$reused" = true
build_failed="$(wait_developer "any(item['id']==$build_id and item['status']=='failed' for item in value['builds'])" 'invalid public source build fails')"
python3 -c 'import json,sys; v=json.loads(sys.argv[1]); item=next(x for x in v["builds"] if x["id"]==int(sys.argv[2])); assert "password" not in (item["output"]+item["errorMessage"]).lower()' "$build_failed" "$build_id"
echo 'developer smoke: build webhook idempotency/failure history passed'

route_payload="$(python3 - "$nginx_port" <<'PY'
import json,sys
print(json.dumps({"domain":"localhost","serviceName":"nginx","targetPort":int(sys.argv[1]),"tlsMode":"off","enabled":True}))
PY
)"
route_created="$(json_post "/api/docker/stacks/$stack_id/developer/routes" "$route_payload")"
route_id="$(python3 -c 'import json,sys; v=json.load(sys.stdin); assert v["route"]["serviceName"]=="nginx"; print(v["route"]["id"])' <<<"$route_created")"
duplicate_route_status="$(curl -sS -o /tmp/remotee-duplicate-route.json -w '%{http_code}' --cookie "$cookie_jar" -H 'Content-Type: application/json' --data "$route_payload" "$base_url/api/docker/stacks/$stack_id/developer/routes")"
test "$duplicate_route_status" = 409
edge_payload="$(python3 - "$edge_http_port" "$edge_https_port" <<'PY'
import json,sys
print(json.dumps({"httpPort":int(sys.argv[1]),"httpsPort":int(sys.argv[2])}))
PY
)"
preview="$(json_post /api/docker/edge/preview "$edge_payload")"
python3 -c 'import json,sys; v=json.load(sys.stdin); assert v["routeCount"]==1 and "http://localhost" in v["caddyfile"] and "host.docker.internal" in v["caddyfile"]' <<<"$preview"
applied="$(json_post /api/docker/edge/apply "$edge_payload")"
python3 -c 'import json,sys; v=json.load(sys.stdin); assert v["ok"] and v["status"]=="applied"' <<<"$applied"
for _ in $(seq 1 30); do
  page="$(curl -sS -H 'Host: localhost' "http://127.0.0.1:$edge_http_port/" || true)"
  grep -qi 'welcome to nginx' <<<"$page" && break
  sleep 1
done
grep -qi 'welcome to nginx' <<<"$page"
echo 'developer smoke: route preview/apply/Caddy proxy passed'

upgraded="$(json_post "/api/docker/stacks/$stack_id/catalog/nginx/upgrade" '{"deploy":true}')"
upgrade_deployment="$(python3 -c 'import json,sys; v=json.load(sys.stdin); assert v["ok"] and v["version"]==2; print(v["deploymentId"])' <<<"$upgraded")"
upgrade_result="$(wait_deployment "$upgrade_deployment")"
python3 -c 'import json,sys; assert json.loads(sys.argv[1])["status"]=="succeeded"' "$upgrade_result"
detail="$(curl --fail --silent --show-error --cookie "$cookie_jar" "$base_url/api/docker/stacks/$stack_id")"
python3 -c 'import json,sys; v=json.load(sys.stdin); assert v["version"]==2 and v["catalog"]=={"slug":"nginx","version":"1.27"}' <<<"$detail"
echo 'developer smoke: catalog upgrade creates a version and deploys'

curl --fail --silent --show-error --cookie "$cookie_jar" -X DELETE "$base_url/api/docker/stacks/$stack_id/developer/routes/$route_id" >/dev/null
printf 'developer platform smoke passed: stack=%s nginx_port=%s edge_http=%s\n' "$stack_id" "$nginx_port" "$edge_http_port"
