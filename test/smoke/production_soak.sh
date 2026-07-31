#!/usr/bin/env bash
set -euo pipefail

base_url="${APP_BASE_URL:-http://127.0.0.1:8080}"
compose_file="${COMPOSE_FILE:-docker-compose.local.yml}"
app_container="${APP_CONTAINER:-remotee_local_app}"
proxy_container="${DOCKER_PROXY_CONTAINER:-remotee_local_docker_proxy}"
office_container="${OFFICE_PREVIEW_CONTAINER:-remotee_local_office_preview}"
duration="${SOAK_SECONDS:-90}"
workers="${SOAK_WORKERS:-8}"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

curl --fail --silent --show-error "$base_url/healthz" -o "$tmp/health-before.json"
python3 - "$base_url" "$duration" "$workers" "$tmp/result.json" <<'PY'
import concurrent.futures
import json
import statistics
import sys
import threading
import time
import urllib.error
import urllib.request

base_url, duration_raw, workers_raw, output_path = sys.argv[1:]
duration = max(10, int(duration_raw))
workers = max(1, min(64, int(workers_raw)))
end = time.monotonic() + duration
routes = (
    ("/healthz", 200),
    ("/readyz", 200),
    ("/", 200),
    ("/assets/app.js", 404),
    ("/assets/legacy-index.html", 404),
    ("/assets/legacy-login.html", 404),
    ("/assets/login.js", 404),
    ("/assets/login.css", 404),
    ("/assets/styles.css", 404),
    ("/assets/shell.css", 404),
    ("/assets/storage-workspace.css", 404),
    ("/assets/screens/dashboard.html", 404),
    ("/api/auth/me", 401),
    ("/api/settings", 401),
    ("/api/unknown-soak-route", 404),
)
lock = threading.Lock()
latencies = []
status_counts = {}
errors = []
requests_total = 0


def worker(worker_id: int) -> None:
    global requests_total
    opener = urllib.request.build_opener()
    index = worker_id
    while time.monotonic() < end:
        path, expected = routes[index % len(routes)]
        index += 1
        started = time.monotonic()
        status = 0
        problem = ""
        try:
            request = urllib.request.Request(
                base_url + path,
                headers={"User-Agent": "remotee-production-soak/1"},
            )
            try:
                response = opener.open(request, timeout=5)
                status = response.status
                response.read(4096)
            except urllib.error.HTTPError as error:
                status = error.code
                error.read(4096)
            if status != expected:
                problem = f"{path}: expected {expected}, got {status}"
        except Exception as error:  # noqa: BLE001 - soak must capture transport failures
            problem = f"{path}: {type(error).__name__}: {error}"
        elapsed_ms = (time.monotonic() - started) * 1000
        with lock:
            requests_total += 1
            latencies.append(elapsed_ms)
            status_counts[str(status)] = status_counts.get(str(status), 0) + 1
            if problem and len(errors) < 100:
                errors.append(problem)
        time.sleep(0.01)


with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
    futures = [pool.submit(worker, worker_id) for worker_id in range(workers)]
    for future in futures:
        future.result()

latencies.sort()

def percentile(fraction: float) -> float:
    if not latencies:
        return 0.0
    index = min(len(latencies) - 1, int(round((len(latencies) - 1) * fraction)))
    return latencies[index]

result = {
    "durationSeconds": duration,
    "workers": workers,
    "requests": requests_total,
    "errors": len(errors),
    "errorSamples": errors[:10],
    "statusCounts": status_counts,
    "latencyMs": {
        "mean": round(statistics.fmean(latencies), 3) if latencies else 0,
        "p50": round(percentile(0.50), 3),
        "p95": round(percentile(0.95), 3),
        "p99": round(percentile(0.99), 3),
        "max": round(max(latencies), 3) if latencies else 0,
    },
}
with open(output_path, "w", encoding="utf-8") as destination:
    json.dump(result, destination, sort_keys=True)
if requests_total < workers * 20 or errors:
    raise SystemExit(1)
PY

# Verify both sidecars recover independently after a controlled restart.
docker compose -f "$compose_file" restart docker-proxy >/dev/null
for _ in $(seq 1 60); do
  [[ "$(docker inspect -f '{{.State.Health.Status}}' "$proxy_container" 2>/dev/null || true)" == healthy ]] && break
  sleep 1
done
test "$(docker inspect -f '{{.State.Health.Status}}' "$proxy_container")" = healthy

docker compose -f "$compose_file" restart office-preview >/dev/null
for _ in $(seq 1 90); do
  [[ "$(docker inspect -f '{{.State.Health.Status}}' "$office_container" 2>/dev/null || true)" == healthy ]] && break
  sleep 1
done
test "$(docker inspect -f '{{.State.Health.Status}}' "$office_container")" = healthy

docker compose -f "$compose_file" restart app >/dev/null
for _ in $(seq 1 60); do
  [[ "$(docker inspect -f '{{.State.Health.Status}}' "$app_container" 2>/dev/null || true)" == healthy ]] && break
  sleep 1
done
test "$(docker inspect -f '{{.State.Health.Status}}' "$app_container")" = healthy

APP_BASE_URL="$base_url" test/smoke/cutover.sh >/dev/null
APP_CONTAINER="$app_container" DOCKER_PROXY_CONTAINER="$proxy_container" OFFICE_PREVIEW_CONTAINER="$office_container" test/smoke/docker_proxy.sh >/dev/null
curl --fail --silent --show-error "$base_url/healthz" -o "$tmp/health-after.json"
python3 - "$tmp/health-before.json" "$tmp/health-after.json" "$tmp/result.json" <<'PY'
import json,sys
with open(sys.argv[1], encoding="utf-8") as source:
    before=json.load(source)
with open(sys.argv[2], encoding="utf-8") as source:
    after=json.load(source)
with open(sys.argv[3], encoding="utf-8") as source:
    result=json.load(source)
assert before["build"] == after["build"], (before["build"], after["build"])
sys.stdout.write("production soak passed: requests=%d errors=%d p95_ms=%.3f p99_ms=%.3f restart=healthy build=%s\n" % (
    result["requests"], result["errors"], result["latencyMs"]["p95"],
    result["latencyMs"]["p99"], after["build"]["commit"],
))
PY
