#!/usr/bin/env bash
set -euo pipefail

base_url="${APP_BASE_URL:-http://127.0.0.1:8080}"
username="${SMOKE_USERNAME:-admin}"
password="${SMOKE_PASSWORD:-${REMOTEE_BOOTSTRAP_ADMIN_PASSWORD:?set SMOKE_PASSWORD or REMOTEE_BOOTSTRAP_ADMIN_PASSWORD}}"
network="${SMOKE_DOCKER_NETWORK:-remotee_local}"
sink_name="remotee_automation_sink_$$"
sink_dir="$(mktemp -d)"
cookie_jar="$(mktemp)"
stack_key="remotee-automation-$(date +%H%M%S)"
stack_id=""
notification_profile_ids=""

cleanup() {
  for profile_id in $notification_profile_ids; do
    curl -sS --cookie "$cookie_jar" -X DELETE "$base_url/api/v1/projects/default/integrations/$profile_id" >/dev/null 2>&1 || true
  done
  if [[ -n "$stack_id" ]]; then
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
    for _ in $(seq 1 30); do
      detail="$(curl -sS --cookie "$cookie_jar" "$base_url/api/docker/stacks/$stack_id/automation" 2>/dev/null || true)"
      active="$(python3 - "$detail" <<'PY'
import json,sys
try:
    value=json.loads(sys.argv[1])
    print(sum(1 for item in value.get("backupRuns",[]) if item.get("status") in ("queued","running")))
except Exception:
    print(0)
PY
)"
      test "$active" = 0 && break
      sleep 1
    done
    curl -sS --cookie "$cookie_jar" -X DELETE "$base_url/api/docker/stacks/$stack_id" >/dev/null 2>&1 || true
  fi
  docker rm -f "$sink_name" >/dev/null 2>&1 || true
  docker run --rm -v "$sink_dir:/data" alpine:3.22 sh -c 'rm -rf /data/* /data/.[!.]* /data/..?*' >/dev/null 2>&1 || true
  docker run --rm -v "$PWD/local-data/stacks:/stacks" alpine:3.20 sh -c 'rm -rf -- "/stacks/$1"' sh "$stack_key" >/dev/null 2>&1 || true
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

curl --fail --silent --show-error --cookie-jar "$cookie_jar" \
  -H 'Content-Type: application/json' \
  --data "$(python3 -c 'import json,sys; sys.stdout.write(json.dumps({"username":sys.argv[1],"password":sys.argv[2]}))' "$username" "$password")" \
  "$base_url/api/auth/login" >/dev/null
curl --fail --silent --show-error --cookie "$cookie_jar" --cookie-jar "$cookie_jar" \
  -H 'Content-Type: application/json' \
  --data "$(python3 -c 'import json,sys; sys.stdout.write(json.dumps({"password":sys.argv[1]}))' "$password")" \
  "$base_url/api/security/reauth" >/dev/null

wait_deployment() {
  local deployment_id="$1" response item
  for _ in $(seq 1 240); do
    response="$(curl --fail --silent --show-error --cookie "$cookie_jar" "$base_url/api/docker/stacks/$stack_id/deployments?limit=100")"
    item="$(python3 - "$deployment_id" "$response" <<'PY'
import json,sys
wanted=int(sys.argv[1]); value=json.loads(sys.argv[2])
item=next((item for item in value["items"] if item["id"]==wanted),None)
if item and item["status"] in ("succeeded","failed","cancelled"):
    sys.stdout.write(json.dumps(item,separators=(",",":")))
PY
)"
    if [[ -n "$item" ]]; then printf '%s\n' "$item"; return 0; fi
    sleep 1
  done
  echo "deployment $deployment_id did not finish" >&2
  return 1
}

wait_automation_expr() {
  local expression="$1" label="$2" response
  for _ in $(seq 1 180); do
    response="$(curl --fail --silent --show-error --cookie "$cookie_jar" "$base_url/api/docker/stacks/$stack_id/automation")"
    if python3 - "$response" "$expression" <<'PY'
import json,sys
value=json.loads(sys.argv[1])
if not eval(sys.argv[2], {"__builtins__":{}}, {"value":value, "any":any, "all":all, "len":len, "next":next}):
    raise SystemExit(1)
PY
    then printf '%s\n' "$response"; return 0; fi
    sleep 1
  done
  echo "automation condition did not become true: $label" >&2
  return 1
}

compose_yaml='services:
  db:
    image: postgres:16-alpine
    environment:
      POSTGRES_DB: appdb
      POSTGRES_USER: appuser
      POSTGRES_PASSWORD_FILE: /run/secrets/db_password
    secrets:
      - db_password
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U appuser -d appdb"]
      interval: 2s
      timeout: 2s
      retries: 30
  worker:
    image: busybox:1.36
    command: ["sh", "-c", "echo automation-ready; sleep 600"]
secrets:
  db_password:
    file: ./secrets/db_password
'
create_payload="$(python3 - "$stack_key" "$compose_yaml" <<'PY'
import json,sys
sys.stdout.write(json.dumps({
  "key":sys.argv[1],"name":"Remotee Automation E2E","description":"phase one automation smoke",
  "composeYaml":sys.argv[2],"environment":{},"secrets":{"db_password":"super-secret-automation"},
  "note":"automation base","deploy":True
}))
PY
)"
created="$(curl --fail --silent --show-error --cookie "$cookie_jar" -H 'Content-Type: application/json' --data "$create_payload" "$base_url/api/docker/stacks")"
read -r stack_id create_deployment_id <<<"$(python3 -c 'import json,sys; value=json.load(sys.stdin); sys.stdout.write("%s %s" % (value["id"], value["deploymentId"]))' <<<"$created")"
create_result="$(wait_deployment "$create_deployment_id")"
python3 -c 'import json,sys; item=json.loads(sys.argv[1]); assert item["status"]=="succeeded"' "$create_result"

db_container=""
for _ in $(seq 1 60); do
  db_container="$(docker ps -q --filter "label=com.docker.compose.project=$stack_key" --filter 'label=com.docker.compose.service=db' | head -1)"
  if [[ -n "$db_container" ]] && [[ "$(docker inspect -f '{{.State.Health.Status}}' "$db_container" 2>/dev/null || true)" = healthy ]]; then break; fi
  sleep 1
done
test -n "$db_container"
test "$(docker inspect -f '{{.State.Health.Status}}' "$db_container")" = healthy
echo "automation smoke: stack ready id=$stack_id"

webhook_payload="$(python3 - "$sink_name" <<'PY'
import json,sys
sys.stdout.write(json.dumps({
  "name":"Phase 1 sink","targetUrl":f"http://{sys.argv[1]}:8080/events","eventPatterns":["deployment.*","stack.health.*","backup.*"],"enabled":True
}))
PY
)"
webhook_created="$(curl --fail --silent --show-error --cookie "$cookie_jar" -H 'Content-Type: application/json' --data "$webhook_payload" "$base_url/api/docker/stacks/$stack_id/automation/webhooks")"
webhook_secret="$(python3 -c 'import json,sys; value=json.load(sys.stdin); assert value["ok"] and value["secret"]; sys.stdout.write(value["secret"])' <<<"$webhook_created")"

slack_profile_payload="$(python3 - "$sink_name" "$stack_key" <<'PY'
import json,sys
sys.stdout.write(json.dumps({
  'key':'automation-slack-'+sys.argv[2],'name':'Automation Slack','kind':'slack',
  'config':{'username':'Remotee Smoke','iconEmoji':':satellite:'},
  'credentials':{'webhookUrl':f'http://{sys.argv[1]}:8080/slack-rate-limit'},'enabled':True
}))
PY
)"
slack_profile_response="$(curl --fail --silent --show-error --cookie "$cookie_jar" -H 'Content-Type: application/json' --data "$slack_profile_payload" "$base_url/api/v1/projects/default/integrations")"
slack_profile_id="$(python3 -c 'import json,sys; v=json.load(sys.stdin); assert v["data"]["configured"]; sys.stdout.write(str(v["data"]["id"]))' <<<"$slack_profile_response")"
notification_profile_ids="$notification_profile_ids $slack_profile_id"
! grep -q 'slack-rate-limit' <<<"$slack_profile_response"

telegram_profile_payload="$(python3 - "$sink_name" "$stack_key" <<'PY'
import json,sys
sys.stdout.write(json.dumps({
  'key':'automation-telegram-'+sys.argv[2],'name':'Automation Telegram','kind':'telegram',
  'config':{'apiBaseUrl':f'http://{sys.argv[1]}:8080','defaultChatId':'-100123456'},
  'credentials':{'botToken':'123456:smoke-secret-token'},'enabled':True
}))
PY
)"
telegram_profile_response="$(curl --fail --silent --show-error --cookie "$cookie_jar" -H 'Content-Type: application/json' --data "$telegram_profile_payload" "$base_url/api/v1/projects/default/integrations")"
telegram_profile_id="$(python3 -c 'import json,sys; v=json.load(sys.stdin); assert v["data"]["configured"]; sys.stdout.write(str(v["data"]["id"]))' <<<"$telegram_profile_response")"
notification_profile_ids="$notification_profile_ids $telegram_profile_id"
! grep -q 'smoke-secret-token' <<<"$telegram_profile_response"

smtp_profile_payload="$(python3 - "$sink_name" "$stack_key" <<'PY'
import json,sys
sys.stdout.write(json.dumps({
  'key':'automation-smtp-'+sys.argv[2],'name':'Automation SMTP','kind':'smtp',
  'config':{'host':sys.argv[1],'port':2525,'fromAddress':'remotee@example.com','fromName':'Remotee Smoke','encryption':'none'},
  'credentials':{},'enabled':True
}))
PY
)"
smtp_profile_response="$(curl --fail --silent --show-error --cookie "$cookie_jar" -H 'Content-Type: application/json' --data "$smtp_profile_payload" "$base_url/api/v1/projects/default/integrations")"
smtp_profile_id="$(python3 -c 'import json,sys; v=json.load(sys.stdin); assert v["data"]["configured"]; sys.stdout.write(str(v["data"]["id"]))' <<<"$smtp_profile_response")"
notification_profile_ids="$notification_profile_ids $smtp_profile_id"

slack_route_payload="$(python3 - "$slack_profile_id" <<'PY'
import json,sys
sys.stdout.write(json.dumps({
  'profileId':int(sys.argv[1]),'name':'Slack deployment route','eventPatterns':['deployment.succeeded'],
  'config':{'channel':'#ops','minimumSeverity':'info','cooldownSeconds':300,
            'subjectTemplate':'{{event.severity}} · {{event.type}} · {{stack.name}}',
            'bodyTemplate':'status={{status}} deployment={{deployment.id}} occurred={{event.occurredAt}}'},
  'enabled':True
}))
PY
)"
slack_route_response="$(curl --fail --silent --show-error --cookie "$cookie_jar" -H 'Content-Type: application/json' --data "$slack_route_payload" "$base_url/api/docker/stacks/$stack_id/automation/notifications")"
slack_route_id="$(python3 -c 'import json,sys; v=json.load(sys.stdin); assert v["ok"]; sys.stdout.write(str(v["notificationRoute"]["id"]))' <<<"$slack_route_response")"

telegram_route_payload="$(python3 - "$telegram_profile_id" <<'PY'
import json,sys
sys.stdout.write(json.dumps({'profileId':int(sys.argv[1]),'name':'Telegram critical route','eventPatterns':['deployment.succeeded'],'config':{'minimumSeverity':'critical','cooldownSeconds':0},'enabled':True}))
PY
)"
telegram_route_response="$(curl --fail --silent --show-error --cookie "$cookie_jar" -H 'Content-Type: application/json' --data "$telegram_route_payload" "$base_url/api/docker/stacks/$stack_id/automation/notifications")"
telegram_route_id="$(python3 -c 'import json,sys; sys.stdout.write(str(json.load(sys.stdin)["notificationRoute"]["id"]))' <<<"$telegram_route_response")"

smtp_route_payload="$(python3 - "$smtp_profile_id" <<'PY'
import json,sys
sys.stdout.write(json.dumps({'profileId':int(sys.argv[1]),'name':'SMTP backup route','eventPatterns':['backup.succeeded'],'config':{'recipients':['Ops <ops@example.com>'],'minimumSeverity':'info','cooldownSeconds':0},'enabled':True}))
PY
)"
smtp_route_response="$(curl --fail --silent --show-error --cookie "$cookie_jar" -H 'Content-Type: application/json' --data "$smtp_route_payload" "$base_url/api/docker/stacks/$stack_id/automation/notifications")"
smtp_route_id="$(python3 -c 'import json,sys; sys.stdout.write(str(json.load(sys.stdin)["notificationRoute"]["id"]))' <<<"$smtp_route_response")"

for route_id in "$slack_route_id" "$telegram_route_id" "$smtp_route_id"; do
  curl --fail --silent --show-error --cookie "$cookie_jar" -X POST "$base_url/api/docker/stacks/$stack_id/automation/notifications/$route_id/test" >/dev/null
done
notification_test_expr="any(item['routeId']==$slack_route_id and item['eventType']=='notification.test' and item['status']=='succeeded' for item in value['notificationDeliveries']) and any(item['routeId']==$telegram_route_id and item['eventType']=='notification.test' and item['status']=='succeeded' for item in value['notificationDeliveries']) and any(item['routeId']==$smtp_route_id and item['eventType']=='notification.test' and item['status']=='succeeded' for item in value['notificationDeliveries'])"
notification_tests="$(wait_automation_expr "$notification_test_expr" 'notification provider tests')"
python3 - "$notification_tests" "$slack_route_id" "$telegram_route_id" "$smtp_route_id" <<'PY'
import json,sys
v=json.loads(sys.argv[1]); route_ids=list(map(int,sys.argv[2:]))
items=[x for x in v['notificationDeliveries'] if x['eventType']=='notification.test' and x['routeId'] in route_ids]
assert len({x['routeId'] for x in items if x['status']=='succeeded'})==3, items
slack=next(x for x in items if x['routeId']==route_ids[0])
assert slack['attempts']>=2 and slack['responseStatus']==200, slack
text=sys.argv[1]
assert 'smoke-secret-token' not in text and 'slack-rate-limit' not in text, text
PY
for _ in $(seq 1 60); do
  test -f "$sink_dir/events.jsonl" && python3 - "$sink_dir/events.jsonl" <<'PY' && break
import json,sys
records=[json.loads(line) for line in open(sys.argv[1],encoding='utf-8') if line.strip()]
assert sum(1 for x in records if x.get('path')=='/slack-rate-limit')>=2
assert any(x.get('path','').endswith('/sendMessage') for x in records)
assert any(x.get('method')=='SMTP' and 'ops@example.com' in ' '.join(x.get('recipients',[])) for x in records)
PY
  sleep 1
done
echo 'automation smoke: Slack retry, Telegram, SMTP test delivery passed'

source_payload='{"repositoryUrl":"https://github.com/example/remotee-app.git","branch":"main","composePath":"compose.yaml","enabled":true}'
source_saved="$(curl --fail --silent --show-error --cookie "$cookie_jar" -H 'Content-Type: application/json' -X PUT --data "$source_payload" "$base_url/api/docker/stacks/$stack_id/automation/source")"
read -r hook_path source_secret <<<"$(python3 -c 'import json,sys; value=json.load(sys.stdin); assert value["ok"]; sys.stdout.write(value["hookPath"]+" "+value["webhookSecret"])' <<<"$source_saved")"
revision='0123456789abcdef0123456789abcdef01234567'
git_payload="$(python3 - "$revision" <<'PY'
import json,sys
sys.stdout.write(json.dumps({"ref":"refs/heads/main","after":sys.argv[1],"head_commit":{"id":sys.argv[1],"message":"Deploy phase one","author":{"name":"Automation Bot"}}},separators=(",",":")))
PY
)"
git_signature="$(python3 - "$source_secret" "$git_payload" <<'PY'
import hashlib,hmac,sys
sys.stdout.write("sha256="+hmac.new(sys.argv[1].encode(),sys.argv[2].encode(),hashlib.sha256).hexdigest())
PY
)"
git_one="$(curl --fail --silent --show-error -H 'Content-Type: application/json' -H "X-Remotee-Signature: $git_signature" --data "$git_payload" "$base_url$hook_path")"
git_two="$(curl --fail --silent --show-error -H 'Content-Type: application/json' -H "X-Remotee-Signature: $git_signature" --data "$git_payload" "$base_url$hook_path")"
read -r git_deployment duplicate_deployment duplicate_reused <<<"$(python3 - "$git_one" "$git_two" <<'PY'
import json,sys
first,second=map(json.loads,sys.argv[1:])
assert first["ok"] and second["ok"]
sys.stdout.write(f'{first["deploymentId"]} {second["deploymentId"]} {str(second["reused"]).lower()}')
PY
)"
test "$git_deployment" = "$duplicate_deployment"
test "$duplicate_reused" = true
git_result="$(wait_deployment "$git_deployment")"
python3 - "$revision" "$git_result" <<'PY'
import json,sys
item=json.loads(sys.argv[2])
assert item["status"]=="succeeded" and item["sourceType"]=="git"
assert item["sourceRevision"]==sys.argv[1] and item["sourceAuthor"]=="Automation Bot"
PY
echo 'automation smoke: signed Git push and provenance passed'

notification_deployment_detail="$(wait_automation_expr 'any(item["routeId"]=='"$slack_route_id"' and item["eventType"]=="deployment.succeeded" and item["status"]=="succeeded" for item in value["notificationDeliveries"]) and any(item["routeId"]=='"$telegram_route_id"' and item["eventType"]=="deployment.succeeded" and item["status"]=="suppressed" for item in value["notificationDeliveries"])' 'notification deployment routing')"
python3 - "$notification_deployment_detail" "$slack_route_id" "$telegram_route_id" <<'PY'
import json,sys
v=json.loads(sys.argv[1]); slack,telegram=map(int,sys.argv[2:])
slack_item=next(x for x in v['notificationDeliveries'] if x['routeId']==slack and x['eventType']=='deployment.succeeded' and x['status']=='succeeded')
telegram_item=next(x for x in v['notificationDeliveries'] if x['routeId']==telegram and x['eventType']=='deployment.succeeded' and x['status']=='suppressed')
assert slack_item['severity']=='info', slack_item
assert telegram_item['suppressedReason']=='below minimum severity', telegram_item
PY

revision_two='1123456789abcdef0123456789abcdef01234567'
git_payload_two="$(python3 - "$revision_two" <<'PY'
import json,sys
sys.stdout.write(json.dumps({"ref":"refs/heads/main","after":sys.argv[1],"head_commit":{"id":sys.argv[1],"message":"Deploy cooldown check","author":{"name":"Automation Bot"}}},separators=(",",":")))
PY
)"
git_signature_two="$(python3 - "$source_secret" "$git_payload_two" <<'PY'
import hashlib,hmac,sys
sys.stdout.write("sha256="+hmac.new(sys.argv[1].encode(),sys.argv[2].encode(),hashlib.sha256).hexdigest())
PY
)"
git_cooldown="$(curl --fail --silent --show-error -H 'Content-Type: application/json' -H "X-Remotee-Signature: $git_signature_two" --data "$git_payload_two" "$base_url$hook_path")"
cooldown_deployment_id="$(python3 -c 'import json,sys; v=json.load(sys.stdin); assert v["ok"]; sys.stdout.write(str(v["deploymentId"]))' <<<"$git_cooldown")"
cooldown_result="$(wait_deployment "$cooldown_deployment_id")"
python3 -c 'import json,sys; assert json.loads(sys.argv[1])["status"]=="succeeded"' "$cooldown_result"
cooldown_detail="$(wait_automation_expr 'any(item["routeId"]=='"$slack_route_id"' and item["eventType"]=="deployment.succeeded" and item["status"]=="suppressed" and item["suppressedReason"]=="cooldown active" for item in value["notificationDeliveries"])' 'notification cooldown suppression')"
python3 - "$cooldown_detail" <<'PY'
import json,sys
v=json.loads(sys.argv[1])
assert v['notificationSummary']['suppressed']>=2, v['notificationSummary']
PY
echo 'automation smoke: notification severity and cooldown suppression passed'

for _ in $(seq 1 60); do
  test -f "$sink_dir/events.jsonl" && grep -q 'deployment.succeeded' "$sink_dir/events.jsonl" && break
  sleep 1
done
test -f "$sink_dir/events.jsonl"
python3 - "$sink_dir/events.jsonl" "$webhook_secret" <<'PY'
import hashlib,hmac,json,sys
records=[json.loads(line) for line in open(sys.argv[1],encoding='utf-8')]
record=next(item for item in records if item.get('method')=='POST' and item.get('event')=='deployment.succeeded')
expected='sha256='+hmac.new(sys.argv[2].encode(),record['body'].encode(),hashlib.sha256).hexdigest()
assert hmac.compare_digest(expected,record['signature'])
body=json.loads(record['body'])
assert body['type']=='deployment.succeeded' and body['data']['stackId']==int(body['data']['stackId'])
PY
echo 'automation smoke: outgoing HMAC webhook passed'

health_payload="$(python3 - "$sink_name" <<'PY'
import json,sys
sys.stdout.write(json.dumps({"mode":"http","serviceName":"","endpointUrl":f"http://{sys.argv[1]}:8080/health","intervalSeconds":10,"timeoutSeconds":2,"failureThreshold":1,"recoveryThreshold":1,"enabled":True}))
PY
)"
curl --fail --silent --show-error --cookie "$cookie_jar" -H 'Content-Type: application/json' -X PUT --data "$health_payload" "$base_url/api/docker/stacks/$stack_id/automation/health" >/dev/null
wait_automation_expr 'value["healthPolicy"] and value["healthPolicy"]["lastStatus"]=="healthy"' 'health healthy' >/dev/null
docker stop "$sink_name" >/dev/null
open_detail="$(wait_automation_expr 'any(item["status"]=="open" for item in value["incidents"])' 'incident open')"
python3 -c 'import json,sys; value=json.loads(sys.argv[1]); assert next(item for item in value["incidents"] if item["status"]=="open")["cause"]' "$open_detail"
docker start "$sink_name" >/dev/null
resolved_detail="$(wait_automation_expr 'any(item["status"]=="resolved" for item in value["incidents"]) and value["healthPolicy"]["lastStatus"]=="healthy"' 'incident resolved')"
python3 -c 'import json,sys; value=json.loads(sys.argv[1]); assert any(item["resolvedAt"] for item in value["incidents"] if item["status"]=="resolved")' "$resolved_detail"
echo 'automation smoke: health incident open/resolve passed'

backup_payload="$(python3 - "$stack_key" "$sink_name" <<'PY'
import json,sys
sys.stdout.write(json.dumps({
  "name":"Postgres S3 backup","engine":"postgres","serviceName":"db","networkName":sys.argv[1]+"_default",
  "databaseName":"appdb","databaseUser":"appuser","passwordSecretName":"db_password","databaseHost":"db","databasePort":5432,
  "intervalMinutes":525600,"retentionCount":2,"destinationType":"s3","enabled":True,
  "destination":{"endpoint":f"http://{sys.argv[2]}:8080","bucket":"remotee-backups","region":"us-east-1","prefix":"phase1","accessKey":"test-access","secretKey":"test-secret","forcePathStyle":True}
}))
PY
)"
backup_saved="$(curl --fail --silent --show-error --cookie "$cookie_jar" -H 'Content-Type: application/json' --data "$backup_payload" "$base_url/api/docker/stacks/$stack_id/automation/backups")"
backup_schedule_id="$(python3 -c 'import json,sys; value=json.load(sys.stdin); assert value["ok"]; sys.stdout.write(str(value["backupSchedule"]["id"]))' <<<"$backup_saved")"
backup_run="$(wait_automation_expr 'any(item["scheduleId"]=='"$backup_schedule_id"' and item["status"] in ("succeeded","failed") for item in value["backupRuns"])' 'backup terminal')"
python3 - "$backup_schedule_id" "$backup_run" <<'PY'
import json,sys
value=json.loads(sys.argv[2]); schedule=int(sys.argv[1])
item=next(item for item in value['backupRuns'] if item['scheduleId']==schedule and item['status'] in ('succeeded','failed'))
assert item['status']=='succeeded', item
assert item['sizeBytes']>0 and len(item['checksumSha256'])==64 and item['objectKey']
assert 'super-secret-automation' not in item['output']+item['errorMessage']
PY
for _ in $(seq 1 60); do
  grep -q '"method":"PUT"' "$sink_dir/events.jsonl" && break
  sleep 1
done
python3 - "$sink_dir/events.jsonl" "$stack_key" <<'PY'
import json,sys
records=[json.loads(line) for line in open(sys.argv[1],encoding='utf-8')]
item=next(item for item in records if item.get('method')=='PUT')
assert item['path'].startswith('/remotee-backups/phase1/'+sys.argv[2]+'/')
assert item['bytes']>0 and item['authorization'].startswith('AWS4-HMAC-SHA256 Credential=test-access/')
assert len(item['sha256'])==64
PY
echo 'automation smoke: PostgreSQL logical backup and S3-compatible upload passed'

smtp_backup_detail="$(wait_automation_expr 'any(item["routeId"]=='"$smtp_route_id"' and item["eventType"]=="backup.succeeded" and item["status"]=="succeeded" for item in value["notificationDeliveries"])' 'SMTP backup notification')"
python3 - "$smtp_backup_detail" "$smtp_route_id" <<'PY'
import json,sys
v=json.loads(sys.argv[1]); route=int(sys.argv[2])
item=next(x for x in v['notificationDeliveries'] if x['routeId']==route and x['eventType']=='backup.succeeded')
assert item['status']=='succeeded' and item['provider']=='smtp' and item['responseStatus']==250, item
PY
python3 - "$sink_dir/events.jsonl" <<'PY'
import json,sys
records=[json.loads(line) for line in open(sys.argv[1],encoding='utf-8') if line.strip()]
emails=[x for x in records if x.get('method')=='SMTP' and 'ops@example.com' in ' '.join(x.get('recipients',[]))]
assert len(emails)>=2, emails
assert any('backup.succeeded' in x.get('body','') for x in emails), emails
PY
echo 'automation smoke: backup event routed through SMTP passed'

final_detail="$(wait_automation_expr 'any(item["status"]=="succeeded" for item in value["deliveries"]) and any(item["eventType"]=="backup.succeeded" for item in value["deliveries"])' 'delivery history')"
python3 - "$final_detail" <<'PY'
import json,sys
value=json.loads(sys.argv[1])
assert value['source']['lastRevision']
assert value['backupSchedules'][0]['destination']['secretKey']=='__REMOTEE_KEEP_SECRET__'
assert any(item['status']=='succeeded' for item in value['deliveries'])
assert value['notificationSummary']['succeeded']>=4
assert value['notificationSummary']['suppressed']>=2
assert any(item['eventType']=='backup.succeeded' and item['provider']=='smtp' and item['status']=='succeeded' for item in value['notificationDeliveries'])
text=sys.argv[1]
assert 'smoke-secret-token' not in text and 'super-secret-automation' not in text and 'slack-rate-limit' not in text
PY

curl --fail --silent --show-error --cookie "$cookie_jar" -X DELETE "$base_url/api/docker/stacks/$stack_id" >/dev/null
stack_id=""
! docker ps -a --format '{{.Label "com.docker.compose.project"}}' | grep -qx "$stack_key"
echo "automation smoke passed: $stack_key"
trap - EXIT
cleanup
