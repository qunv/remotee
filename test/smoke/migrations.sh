#!/usr/bin/env bash
set -euo pipefail

postgres_container="${SMOKE_POSTGRES_CONTAINER:-server_manager_local_postgres}"
network="${SMOKE_DOCKER_NETWORK:-server_manager_local}"
image="${SMOKE_APP_IMAGE:-server-manager-remotee:local}"
user="${SERVER_MANAGER_DATABASE_USER:-tuandvm}"
password="${SERVER_MANAGER_DATABASE_PASSWORD:?set SERVER_MANAGER_DATABASE_PASSWORD}"
database="remotee_migration_smoke_${RANDOM}_$$"

cleanup() {
  docker exec "$postgres_container" dropdb --if-exists -U "$user" "$database" >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker exec "$postgres_container" createdb -U "$user" "$database"

for migration in db/migrations/*.sql; do
  docker exec -i "$postgres_container" psql -v ON_ERROR_STOP=1 -U "$user" -d "$database" <"$migration" >/dev/null
done

seeded_users="$(docker exec "$postgres_container" psql -At -v ON_ERROR_STOP=1 -U "$user" -d "$database" -c "SELECT COUNT(*) FROM app_users")"
test "$seeded_users" = 0

run_migrator() {
  docker run --rm --network "$network" \
    -e APP_CONFIG_FILE=/app/config/app_config.json \
    -e SERVER_MANAGER_DATABASE_HOST=postgres \
    -e SERVER_MANAGER_DATABASE_PORT=5432 \
    -e SERVER_MANAGER_DATABASE_NAME="$database" \
    -e SERVER_MANAGER_DATABASE_USER="$user" \
    -e SERVER_MANAGER_DATABASE_PASSWORD="$password" \
    -e SERVER_MANAGER_SECURITY_SECRET=migration-smoke-secure-secret \
    "$image" ./remotee-migrate >/dev/null
}

run_migrator
run_migrator

result="$(docker exec "$postgres_container" psql -At -v ON_ERROR_STOP=1 -U "$user" -d "$database" -c "
SELECT
  (SELECT COUNT(*) FROM remotee_schema_migrations),
  EXISTS(SELECT 1 FROM information_schema.columns WHERE table_name='account_sessions' AND column_name='reauthenticated_at'),
  EXISTS(SELECT 1 FROM information_schema.columns WHERE table_name='account_sessions' AND column_name='token_hash' AND is_nullable='NO'),
  to_regclass('public.public_share_unlock_sessions') IS NOT NULL,
  to_regclass('public.share_unlock_sessions') IS NOT NULL,
  to_regclass('public.file_share_download_reservations') IS NOT NULL;")"
IFS='|' read -r migration_count has_reauth has_session_hash has_public_unlock has_session_unlock has_download_reservations <<<"$result"
test "$migration_count" = 4
test "$has_reauth" = t
test "$has_session_hash" = t
test "$has_public_unlock" = t
test "$has_session_unlock" = t
test "$has_download_reservations" = t

printf 'migration smoke passed: database=%s remotee_migrations=%s seeded_users=%s idempotent=yes\n' "$database" "$migration_count" "$seeded_users"
