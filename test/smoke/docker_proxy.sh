#!/usr/bin/env bash
set -euo pipefail

app_container="${APP_CONTAINER:-server_manager_local_app}"
proxy_container="${DOCKER_PROXY_CONTAINER:-server_manager_local_docker_proxy}"

if docker inspect "$app_container" --format '{{range .Mounts}}{{println .Destination}}{{end}}' | grep -qx '/var/run/docker.sock'; then
  echo 'app container still mounts Docker socket' >&2
  exit 1
fi
docker exec "$app_container" sh -lc 'test ! -S /var/run/docker.sock'

proxy_health="$(docker exec "$app_container" curl --fail --silent --show-error http://docker-proxy:2375/healthz)"
python3 - "$proxy_health" <<'PY'
import json,sys
value=json.loads(sys.argv[1])
assert value["status"]=="ok"
PY

docker_info="$(docker exec "$app_container" curl --fail --silent --show-error http://docker-proxy:2375/v1.45/info)"
python3 - "$docker_info" <<'PY'
import json,sys
value=json.loads(sys.argv[1])
assert value.get("ServerVersion")
PY

before="$(docker exec "$app_container" curl --fail --silent --show-error http://docker-proxy:2375/metrics | awk '/decision="denied"/{print $2}')"
status="$(docker exec "$app_container" curl -sS -o /tmp/docker-proxy-denied.json -w '%{http_code}' -X POST http://docker-proxy:2375/v1.45/containers/demo/exec)"
test "$status" = 403
docker exec "$app_container" grep -q 'docker_proxy_denied' /tmp/docker-proxy-denied.json
after="$(docker exec "$app_container" curl --fail --silent --show-error http://docker-proxy:2375/metrics | awk '/decision="denied"/{print $2}')"
test "$after" -gt "$before"

build_tag="remotee-proxy-smoke:$RANDOM-$RANDOM"
docker exec "$app_container" sh -lc 'rm -rf /tmp/proxy-build-smoke && mkdir -p /tmp/proxy-build-smoke && printf "FROM scratch\nLABEL remotee.proxy.smoke=true\n" > /tmp/proxy-build-smoke/Dockerfile'
docker exec -e DOCKER_HOST=tcp://docker-proxy:2375 -e DOCKER_BUILDKIT=0 "$app_container" \
  docker build -q -t "$build_tag" /tmp/proxy-build-smoke >/dev/null
docker exec -e DOCKER_HOST=tcp://docker-proxy:2375 "$app_container" docker image inspect "$build_tag" >/dev/null
docker exec -e DOCKER_HOST=tcp://docker-proxy:2375 "$app_container" docker image rm "$build_tag" >/dev/null

published="$(docker port "$proxy_container" 2375/tcp 2>/dev/null || true)"
test -z "$published"

printf 'Docker proxy smoke passed: app-socket=absent info=allowed exec=403 build=ok denied=%s->%s external-port=closed\n' "$before" "$after"
