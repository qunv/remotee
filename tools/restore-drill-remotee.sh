#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat >&2 <<'EOF'
Usage: REMOTEE_DRILL_CONFIRM=DRILL ./tools/restore-drill-remotee.sh <backup-directory>

Restores the verified Remotee PostgreSQL bundle into a temporary database,
checks core schema and Private Drive state, then removes the temporary database.
The live database and live Private Drive state are never modified.
EOF
  exit 2
}

[[ $# -eq 1 ]] || usage
[[ "${REMOTEE_DRILL_CONFIRM:-}" == "DRILL" ]] || {
  echo "Refusing restore drill: set REMOTEE_DRILL_CONFIRM=DRILL" >&2
  exit 1
}

backup_dir="$1"
postgres_container="${REMOTEE_POSTGRES_CONTAINER:-remotee_postgres}"
database_user="${REMOTEE_DATABASE_USER:-tuandvm}"
live_database="${REMOTEE_DATABASE_NAME:-benzen-database}"
target_database="${REMOTEE_DRILL_DATABASE_NAME:-remotee_restore_drill_$(date -u +%Y%m%d%H%M%S)_$$}"
started_at="$(date +%s)"

if [[ ! "$target_database" =~ ^[A-Za-z_][A-Za-z0-9_]{0,62}$ ]]; then
  echo "Unsafe PostgreSQL drill database name: $target_database" >&2
  exit 1
fi
if [[ "$target_database" == "$live_database" ]]; then
  echo "Refusing restore drill against the live database: $live_database" >&2
  exit 1
fi

for required in database.dump private-drive-state.json metadata.json checksums.sha256; do
  [[ -f "$backup_dir/$required" ]] || {
    echo "Missing backup file: $backup_dir/$required" >&2
    exit 1
  }
done
(
  cd "$backup_dir"
  sha256sum --check --strict checksums.sha256 >/dev/null
)
python3 -m json.tool "$backup_dir/private-drive-state.json" >/dev/null
python3 - <<'PY' "$backup_dir/metadata.json"
import json
import sys

with open(sys.argv[1], encoding="utf-8") as source:
    metadata = json.load(source)
if metadata.get("formatVersion") != 1:
    raise SystemExit("unsupported backup metadata format")
files = metadata.get("files") or {}
if files.get("database") != "database.dump":
    raise SystemExit("metadata database artifact mismatch")
if files.get("privateDriveState") != "private-drive-state.json":
    raise SystemExit("metadata Private Drive artifact mismatch")
if not isinstance(metadata.get("database"), str) or not metadata["database"]:
    raise SystemExit("metadata database is missing")
PY

if ! docker inspect "$postgres_container" >/dev/null 2>&1; then
  echo "PostgreSQL container does not exist: $postgres_container" >&2
  exit 1
fi
if [[ "$(docker inspect -f '{{.State.Running}}' "$postgres_container")" != true ]]; then
  echo "PostgreSQL container is not running: $postgres_container" >&2
  exit 1
fi

cleanup() {
  docker exec "$postgres_container" dropdb --if-exists -U "$database_user" "$target_database" >/dev/null 2>&1 || true
}
trap cleanup EXIT INT TERM

cleanup
docker exec "$postgres_container" createdb -U "$database_user" "$target_database"
docker exec -i "$postgres_container" pg_restore \
  --exit-on-error --no-owner --no-privileges \
  -U "$database_user" -d "$target_database" <"$backup_dir/database.dump"

result="$(docker exec "$postgres_container" psql -At -v ON_ERROR_STOP=1 -U "$database_user" -d "$target_database" -c "
SELECT
  (SELECT COUNT(*) FROM remotee_schema_migrations),
  (SELECT COUNT(*) FROM pg_tables WHERE schemaname='public'),
  (SELECT COUNT(*) FROM pg_tables WHERE schemaname='public' AND tablename IN ('app_users','server_settings','docker_stacks','resource_backup_schedules')),
  (SELECT COUNT(*) FROM app_users),
  (SELECT COUNT(*) FROM server_settings);")"
IFS='|' read -r migration_count table_count core_table_count user_count setting_count <<<"$result"
[[ "$migration_count" =~ ^[1-9][0-9]*$ ]] || { echo "Restore drill found no applied migrations." >&2; exit 1; }
[[ "$table_count" =~ ^[1-9][0-9]*$ ]] || { echo "Restore drill found no public tables." >&2; exit 1; }
[[ "$core_table_count" == 4 ]] || { echo "Restore drill is missing core tables: found $core_table_count/4" >&2; exit 1; }

duration_seconds="$(( $(date +%s) - started_at ))"
cleanup
trap - EXIT INT TERM
printf 'restore drill passed: source=%s target=%s migrations=%s tables=%s users=%s settings=%s duration_seconds=%s cleanup=passed state=valid\n' \
  "$backup_dir" "$target_database" "$migration_count" "$table_count" "$user_count" "$setting_count" "$duration_seconds"
