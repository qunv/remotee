#!/usr/bin/env bash
set -euo pipefail

usage() {
  echo "Usage: ./tools/observe-production.sh <release-manifest.json> [output-directory]" >&2
  exit 2
}
[[ $# -ge 1 && $# -le 2 ]] || usage
manifest="$1"
output_dir="${2:-release-observation/$(date -u +%Y%m%dT%H%M%SZ)}"
base_url="${SERVER_MANAGER_PRODUCTION_URL:?set SERVER_MANAGER_PRODUCTION_URL}"
app_container="${SERVER_MANAGER_APP_CONTAINER:-server_manager_app}"
proxy_container="${SERVER_MANAGER_DOCKER_PROXY_CONTAINER:-server_manager_docker_proxy}"
office_container="${SERVER_MANAGER_OFFICE_PREVIEW_CONTAINER:-server_manager_office_preview}"
duration="${SERVER_MANAGER_OBSERVE_SECONDS:-86400}"
interval="${SERVER_MANAGER_OBSERVE_INTERVAL_SECONDS:-30}"
[[ "$duration" =~ ^[0-9]+$ && "$duration" -gt 0 ]]
[[ "$interval" =~ ^[0-9]+$ && "$interval" -gt 0 ]]

expected_commit="$(python3 - "$manifest" <<'PY'
import json,sys
with open(sys.argv[1], encoding="utf-8") as source:
    sys.stdout.write(str(json.load(source)["runtimeCommit"]))
PY
)"
start_epoch="$(date +%s)"
end_epoch="$((start_epoch + duration))"
start_rfc3339="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
app_restart_before="$(docker inspect -f '{{.RestartCount}}' "$app_container")"
proxy_restart_before="$(docker inspect -f '{{.RestartCount}}' "$proxy_container")"
office_restart_before="$(docker inspect -f '{{.RestartCount}}' "$office_container")"
failures=0
samples=0
umask 077
mkdir -p "$output_dir"
printf 'timestamp\thttp_status\ttotal_seconds\tcommit\tapp_health\tproxy_health\toffice_health\tapp_restarts\tproxy_restarts\toffice_restarts\n' >"$output_dir/samples.tsv"

while [[ "$(date +%s)" -lt "$end_epoch" ]]; do
  timestamp="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  response_file="$output_dir/.health.json"
  if ! result="$(curl -sS -o "$response_file" -w '%{http_code}\t%{time_total}' "$base_url/healthz")"; then
    result=$'000\t0'
  fi
  status="${result%%$'\t'*}"
  latency="${result#*$'\t'}"
  commit=""
  if [[ "$status" == 200 ]]; then
    commit="$(python3 - "$response_file" <<'PY' 2>/dev/null || true
import json,sys
with open(sys.argv[1], encoding="utf-8") as source:
    sys.stdout.write(str(json.load(source)["build"]["commit"]))
PY
)"
  fi
  app_health="$(docker inspect -f '{{.State.Health.Status}}' "$app_container" 2>/dev/null || printf missing)"
  proxy_health="$(docker inspect -f '{{.State.Health.Status}}' "$proxy_container" 2>/dev/null || printf missing)"
  office_health="$(docker inspect -f '{{.State.Health.Status}}' "$office_container" 2>/dev/null || printf missing)"
  app_restarts="$(docker inspect -f '{{.RestartCount}}' "$app_container" 2>/dev/null || printf -1)"
  proxy_restarts="$(docker inspect -f '{{.RestartCount}}' "$proxy_container" 2>/dev/null || printf -1)"
  office_restarts="$(docker inspect -f '{{.RestartCount}}' "$office_container" 2>/dev/null || printf -1)"
  printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' \
    "$timestamp" "$status" "$latency" "$commit" "$app_health" "$proxy_health" "$office_health" "$app_restarts" "$proxy_restarts" "$office_restarts" \
    >>"$output_dir/samples.tsv"
  samples=$((samples + 1))
  if [[ "$status" != 200 || ${#commit} -lt 7 || "$expected_commit" != "$commit"* || "$app_health" != healthy || "$proxy_health" != healthy || "$office_health" != healthy ]]; then
    failures=$((failures + 1))
  fi
  sleep "$interval"
done
rm -f "$output_dir/.health.json"

app_restart_after="$(docker inspect -f '{{.RestartCount}}' "$app_container")"
proxy_restart_after="$(docker inspect -f '{{.RestartCount}}' "$proxy_container")"
office_restart_after="$(docker inspect -f '{{.RestartCount}}' "$office_container")"
error_log="$output_dir/error-log.txt"
{
  docker logs --since "$start_rfc3339" "$app_container" 2>&1
  docker logs --since "$start_rfc3339" "$proxy_container" 2>&1
  docker logs --since "$start_rfc3339" "$office_container" 2>&1
} | grep -Ei '"level":"ERROR"|panic|migration_pending|upstream error' >"$error_log" || true

python3 - "$output_dir/summary.json" "$start_rfc3339" "$duration" "$interval" "$samples" "$failures" \
  "$expected_commit" "$app_restart_before" "$app_restart_after" "$proxy_restart_before" "$proxy_restart_after" \
  "$office_restart_before" "$office_restart_after" "$error_log" <<'PY'
import json,os,sys
(
 path,started,duration,interval,samples,failures,commit,
 app_before,app_after,proxy_before,proxy_after,office_before,office_after,error_log,
)=sys.argv[1:]
value={
 "formatVersion":1,
 "startedAt":started,
 "durationSeconds":int(duration),
 "intervalSeconds":int(interval),
 "samples":int(samples),
 "failedSamples":int(failures),
 "runtimeCommit":commit,
 "appRestarts":{"before":int(app_before),"after":int(app_after)},
 "proxyRestarts":{"before":int(proxy_before),"after":int(proxy_after)},
 "officeRestarts":{"before":int(office_before),"after":int(office_after)},
 "errorLogLines":sum(1 for _ in open(error_log,encoding="utf-8")),
}
with open(path,"w",encoding="utf-8") as output:
 json.dump(value,output,indent=2,sort_keys=True)
 output.write("\n")
os.chmod(path,0o600)
PY
(
  cd "$output_dir"
  sha256sum samples.tsv error-log.txt summary.json >checksums.sha256
  chmod 600 checksums.sha256
)

[[ "$failures" -eq 0 ]]
[[ "$app_restart_before" == "$app_restart_after" ]]
[[ "$proxy_restart_before" == "$proxy_restart_after" ]]
[[ "$office_restart_before" == "$office_restart_after" ]]
[[ ! -s "$error_log" ]]
printf 'production observation passed: duration=%ss samples=%s runtime=%s evidence=%s\n' \
  "$duration" "$samples" "$expected_commit" "$output_dir"
