#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat >&2 <<'EOF'
Usage: SERVER_MANAGER_RESTORE_CONFIRM=RESTORE ./tools/restore-server-manager.sh <backup-directory>

The application container must be stopped unless SERVER_MANAGER_ALLOW_RUNNING_APP=true.
EOF
  exit 2
}

[[ $# -eq 1 ]] || usage
[[ "${SERVER_MANAGER_RESTORE_CONFIRM:-}" == "RESTORE" ]] || {
  echo "Refusing restore: set SERVER_MANAGER_RESTORE_CONFIRM=RESTORE" >&2
  exit 1
}

backup_dir="$1"
postgres_container="${SERVER_MANAGER_POSTGRES_CONTAINER:-server_manager_postgres}"
app_container="${SERVER_MANAGER_APP_CONTAINER-server_manager_app}"
database_user="${SERVER_MANAGER_DATABASE_USER:-tuandvm}"
database_name="${SERVER_MANAGER_DATABASE_NAME:-benzen-database}"
workspace_root="${SERVER_MANAGER_WORKSPACE_ROOT:-/home/ubuntu/Workspace}"
state_dir="$workspace_root/.private-drive"
state_file="$state_dir/state.json"
lock_file="$state_dir/state.lock"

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
python3 -m json.tool "$backup_dir/metadata.json" >/dev/null

if [[ -n "$app_container" ]] && docker inspect "$app_container" >/dev/null 2>&1; then
  running="$(docker inspect -f '{{.State.Running}}' "$app_container")"
  if [[ "$running" == true && "${SERVER_MANAGER_ALLOW_RUNNING_APP:-false}" != true ]]; then
    echo "Refusing restore while application container is running: $app_container" >&2
    echo "Stop the application first or set SERVER_MANAGER_ALLOW_RUNNING_APP=true only for an isolated drill." >&2
    exit 1
  fi
fi

# Restore the database first. --clean/--if-exists makes repeated drills
# deterministic while --no-owner/--no-privileges keeps the target portable.
docker exec -i "$postgres_container" pg_restore \
  --clean --if-exists --exit-on-error --no-owner --no-privileges \
  -U "$database_user" -d "$database_name" <"$backup_dir/database.dump"

umask 077
mkdir -p "$state_dir"
source_state="$(realpath "$backup_dir/private-drive-state.json")"
(
  flock -x 9
  temporary="$(mktemp "$state_dir/.state.restore.XXXXXX")"
  trap 'rm -f "$temporary"' EXIT
  cp -- "$source_state" "$temporary"
  chmod 600 "$temporary"
  sync "$temporary"
  mv -f -- "$temporary" "$state_file"
  trap - EXIT
) 9>"$lock_file"

printf 'restore completed: database=%s state=%s\n' "$database_name" "$state_file"
