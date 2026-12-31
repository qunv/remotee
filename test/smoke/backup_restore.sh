#!/usr/bin/env bash
set -euo pipefail

postgres_container="${SMOKE_POSTGRES_CONTAINER:-remotee_local_postgres}"
network="${SMOKE_DOCKER_NETWORK:-remotee_local}"
image="${SMOKE_APP_IMAGE:-remotee:local}"
user="${REMOTEE_DATABASE_USER:-remotee}"
password="${REMOTEE_DATABASE_PASSWORD:?set REMOTEE_DATABASE_PASSWORD}"
database="remotee_backup_smoke_${RANDOM}_$$"
temporary="$(mktemp -d)"
workspace="$temporary/workspace"
backup="$temporary/backup"
state="$workspace/.private-drive/state.json"

cleanup() {
  docker exec "$postgres_container" dropdb --if-exists -U "$user" "$database" >/dev/null 2>&1 || true
  rm -rf "$temporary"
}
trap cleanup EXIT
mkdir -p "$(dirname "$state")" "$backup"
printf '{"version":1,"backupSmoke":"before","events":[]}\n' >"$state"

docker exec "$postgres_container" createdb -U "$user" "$database"
for migration in db/migrations/*.sql; do
  docker exec -i "$postgres_container" psql -v ON_ERROR_STOP=1 -U "$user" -d "$database" <"$migration" >/dev/null
done

docker run --rm --network "$network" \
  -e REMOTEE_CONFIG_FILE=/app/config/remotee.json \
  -e REMOTEE_DATABASE_HOST=postgres \
  -e REMOTEE_DATABASE_PORT=5432 \
  -e REMOTEE_DATABASE_NAME="$database" \
  -e REMOTEE_DATABASE_USER="$user" \
  -e REMOTEE_DATABASE_PASSWORD="$password" \
  -e REMOTEE_SECURITY_SECRET=backup-restore-smoke-secure-secret \
  "$image" ./remotee-migrate >/dev/null

docker exec "$postgres_container" psql -v ON_ERROR_STOP=1 -U "$user" -d "$database" -c \
  "INSERT INTO server_settings(setting_key,value) VALUES('backup-smoke','{\"value\":\"before\"}'::jsonb) ON CONFLICT(setting_key) DO UPDATE SET value=EXCLUDED.value" >/dev/null

REMOTEE_POSTGRES_CONTAINER="$postgres_container" \
REMOTEE_DATABASE_USER="$user" \
REMOTEE_DATABASE_NAME="$database" \
REMOTEE_WORKSPACE_ROOT="$workspace" \
  ./tools/backup-remotee.sh "$backup" >/dev/null

# First prove the verified bundle restores into an isolated database and is
# cleaned up without mutating the live smoke database or Private Drive state.
REMOTEE_DRILL_CONFIRM=DRILL \
REMOTEE_POSTGRES_CONTAINER="$postgres_container" \
REMOTEE_DATABASE_USER="$user" \
REMOTEE_DATABASE_NAME="$database" \
  ./tools/restore-drill-remotee.sh "$backup" >/dev/null

# Corrupt both targets, then prove destructive restore reverts them from the verified bundle.
docker exec "$postgres_container" psql -v ON_ERROR_STOP=1 -U "$user" -d "$database" -c \
  "UPDATE server_settings SET value='{\"value\":\"after\"}'::jsonb WHERE setting_key='backup-smoke'" >/dev/null
printf '{"version":1,"backupSmoke":"after"}\n' >"$state"

REMOTEE_RESTORE_CONFIRM=RESTORE \
REMOTEE_APP_CONTAINER= \
REMOTEE_POSTGRES_CONTAINER="$postgres_container" \
REMOTEE_DATABASE_USER="$user" \
REMOTEE_DATABASE_NAME="$database" \
REMOTEE_WORKSPACE_ROOT="$workspace" \
  ./tools/restore-remotee.sh "$backup" >/dev/null

value="$(docker exec "$postgres_container" psql -At -v ON_ERROR_STOP=1 -U "$user" -d "$database" -c "SELECT value->>'value' FROM server_settings WHERE setting_key='backup-smoke'")"
test "$value" = before
python3 -c 'import json,sys; assert json.load(open(sys.argv[1]))["backupSmoke"]=="before"' "$state"
(
  cd "$backup"
  sha256sum --check --strict checksums.sha256 >/dev/null
)

printf 'backup/restore/drill smoke passed: database=%s state=restored checksums=valid isolated_drill=passed\n' "$database"
