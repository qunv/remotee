#!/usr/bin/env bash
set -euo pipefail

postgres_container="${SMOKE_POSTGRES_CONTAINER:-remotee_local_postgres}"
network="${SMOKE_DOCKER_NETWORK:-remotee_local}"
image="${SMOKE_APP_IMAGE:-remotee:local}"
user="${REMOTEE_DATABASE_USER:-tuandvm}"
password="${REMOTEE_DATABASE_PASSWORD:?set REMOTEE_DATABASE_PASSWORD}"
database="remotee_migration_smoke_${RANDOM}_$$"
expected_migration_count="$(find db/migrations -maxdepth 1 -type f -name '*.sql' | wc -l | tr -d '[:space:]')"
[[ "$expected_migration_count" =~ ^[1-9][0-9]*$ ]] || { echo "No SQL migrations found." >&2; exit 1; }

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
    -e REMOTEE_CONFIG_FILE=/app/config/remotee.json \
    -e REMOTEE_DATABASE_HOST=postgres \
    -e REMOTEE_DATABASE_PORT=5432 \
    -e REMOTEE_DATABASE_NAME="$database" \
    -e REMOTEE_DATABASE_USER="$user" \
    -e REMOTEE_DATABASE_PASSWORD="$password" \
    -e REMOTEE_SECURITY_SECRET=migration-smoke-secure-secret \
    "$image" ./remotee-migrate >/dev/null
}

run_migrator
run_migrator

result="$(docker exec "$postgres_container" psql -At -v ON_ERROR_STOP=1 -U "$user" -d "$database" -c "
SELECT
  (SELECT COUNT(*) FROM remotee_schema_migrations),
  (SELECT COUNT(*) FROM pg_tables WHERE schemaname='public'),
  (SELECT COUNT(*) FROM pg_tables WHERE schemaname='public' AND tablename LIKE 'firmware_%'),
  EXISTS(SELECT 1 FROM information_schema.columns WHERE table_name='account_sessions' AND column_name='reauthenticated_at'),
  EXISTS(SELECT 1 FROM information_schema.columns WHERE table_name='account_sessions' AND column_name='token_hash' AND is_nullable='NO'),
  to_regclass('public.public_share_unlock_sessions') IS NOT NULL,
  to_regclass('public.share_unlock_sessions') IS NOT NULL,
  to_regclass('public.file_share_download_reservations') IS NOT NULL,
  to_regclass('public.docker_stack_deployments') IS NOT NULL,
  to_regclass('public.event_outbox') IS NOT NULL,
  EXISTS(SELECT 1 FROM information_schema.columns WHERE table_name='docker_stack_deployments' AND column_name='idempotency_key'),
  EXISTS(SELECT 1 FROM information_schema.columns WHERE table_name='docker_stack_deployments' AND column_name='cancel_requested_at'),
  to_regclass('public.docker_stack_sources') IS NOT NULL,
  to_regclass('public.webhook_subscriptions') IS NOT NULL,
  to_regclass('public.webhook_deliveries') IS NOT NULL,
  to_regclass('public.stack_health_policies') IS NOT NULL,
  to_regclass('public.stack_health_incidents') IS NOT NULL,
  to_regclass('public.resource_backup_schedules') IS NOT NULL,
  to_regclass('public.resource_backup_runs') IS NOT NULL,
  to_regclass('public.source_build_runs') IS NOT NULL,
  to_regclass('public.scheduled_container_tasks') IS NOT NULL,
  to_regclass('public.scheduled_container_task_runs') IS NOT NULL,
  to_regclass('public.stack_routes') IS NOT NULL,
  to_regclass('public.stack_edge_proxy_state') IS NOT NULL,
  EXISTS(SELECT 1 FROM information_schema.columns WHERE table_name='docker_stacks' AND column_name='catalog_slug'),
  EXISTS(SELECT 1 FROM information_schema.columns WHERE table_name='docker_stack_sources' AND column_name='registry_password_cipher'),
  EXISTS(SELECT 1 FROM information_schema.columns WHERE table_name='stack_routes' AND column_name='service_name'),
  to_regclass('public.scheduled_container_task_runs_active_idx') IS NOT NULL,
  to_regclass('public.source_build_runs_idempotency_idx') IS NOT NULL;")"
IFS='|' read -r migration_count table_count firmware_table_count has_reauth has_session_hash has_public_unlock has_session_unlock has_download_reservations has_stack_deployments has_event_outbox has_idempotency has_cancel has_sources has_webhooks has_deliveries has_health has_incidents has_backup_schedules has_backup_runs has_build_runs has_tasks has_task_runs has_routes has_edge has_catalog_pin has_registry_cipher has_route_service has_task_active_idx has_build_idempotency_idx <<<"$result"
test "$migration_count" = "$expected_migration_count"
test "$table_count" = 46
test "$firmware_table_count" = 0
test "$has_reauth" = t
test "$has_session_hash" = t
test "$has_public_unlock" = t
test "$has_session_unlock" = t
test "$has_download_reservations" = t
test "$has_stack_deployments" = t
test "$has_event_outbox" = t
test "$has_idempotency" = t
test "$has_cancel" = t
test "$has_sources" = t
test "$has_webhooks" = t
test "$has_deliveries" = t
test "$has_health" = t
test "$has_incidents" = t
test "$has_backup_schedules" = t
test "$has_backup_runs" = t
test "$has_build_runs" = t
test "$has_tasks" = t
test "$has_task_runs" = t
test "$has_routes" = t
test "$has_edge" = t
test "$has_catalog_pin" = t
test "$has_registry_cipher" = t
test "$has_route_service" = t
test "$has_task_active_idx" = t
test "$has_build_idempotency_idx" = t

printf 'migration smoke passed: database=%s remotee_migrations=%s tables=%s firmware_tables=%s seeded_users=%s idempotent=yes\n' "$database" "$migration_count" "$table_count" "$firmware_table_count" "$seeded_users"
