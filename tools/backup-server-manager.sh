#!/usr/bin/env bash
set -euo pipefail

usage() {
  echo "Usage: $0 <empty-backup-directory>" >&2
  exit 2
}

[[ $# -eq 1 ]] || usage
backup_dir="$1"
postgres_container="${SERVER_MANAGER_POSTGRES_CONTAINER:-server_manager_postgres}"
database_user="${SERVER_MANAGER_DATABASE_USER:-tuandvm}"
database_name="${SERVER_MANAGER_DATABASE_NAME:-benzen-database}"
workspace_root="${SERVER_MANAGER_WORKSPACE_ROOT:-/home/ubuntu/Workspace}"
state_dir="$workspace_root/.private-drive"
state_file="$state_dir/state.json"
lock_file="$state_dir/state.lock"

umask 077
mkdir -p "$backup_dir"
if find "$backup_dir" -mindepth 1 -maxdepth 1 -print -quit | grep -q .; then
  echo "Backup directory must be empty: $backup_dir" >&2
  exit 1
fi
mkdir -p "$state_dir"
if [[ ! -f "$state_file" ]]; then
  echo "Private Drive state does not exist: $state_file" >&2
  exit 1
fi

# pg_dump writes a portable custom-format archive and never exposes the
# database password in process arguments.
docker exec "$postgres_container" pg_dump \
  --format=custom --compress=6 --no-owner --no-privileges \
  -U "$database_user" "$database_name" >"$backup_dir/database.dump"
chmod 600 "$backup_dir/database.dump"

# Coordinate with both Go and rollback C++ processes through their shared
# flock file, then copy a consistent state snapshot.
(
  flock -s 9
  cp -- "$state_file" "$backup_dir/private-drive-state.json"
) 9>"$lock_file"
chmod 600 "$backup_dir/private-drive-state.json"
python3 -m json.tool "$backup_dir/private-drive-state.json" >/dev/null

created_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
git_commit="$(git rev-parse --verify HEAD 2>/dev/null || printf unknown)"
python3 - <<'PY' "$backup_dir/metadata.json" "$created_at" "$database_name" "$database_user" "$workspace_root" "$git_commit"
import json
import os
import sys

path, created_at, database, user, workspace, commit = sys.argv[1:]
metadata = {
    "formatVersion": 1,
    "createdAt": created_at,
    "database": database,
    "databaseUser": user,
    "workspaceRoot": workspace,
    "gitCommit": commit,
    "files": {
        "database": "database.dump",
        "privateDriveState": "private-drive-state.json",
    },
}
with open(path, "w", encoding="utf-8") as output:
    json.dump(metadata, output, ensure_ascii=False, indent=2)
    output.write("\n")
os.chmod(path, 0o600)
PY

(
  cd "$backup_dir"
  sha256sum database.dump private-drive-state.json metadata.json >checksums.sha256
  chmod 600 checksums.sha256
)

printf 'backup completed: directory=%s database=%s state=%s\n' "$backup_dir" "$database_name" "$state_file"
