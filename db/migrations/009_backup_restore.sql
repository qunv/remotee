-- Persist destructive restore operations separately from backup creation so
-- operators can audit exactly which artifact was restored and whether its
-- checksum was verified before any database mutation.
CREATE TABLE IF NOT EXISTS resource_restore_runs (
  id BIGSERIAL PRIMARY KEY,
  backup_run_id BIGINT NOT NULL REFERENCES resource_backup_runs(id) ON DELETE CASCADE,
  schedule_id BIGINT NOT NULL REFERENCES resource_backup_schedules(id) ON DELETE CASCADE,
  stack_id BIGINT NOT NULL REFERENCES docker_stacks(id) ON DELETE CASCADE,
  mode VARCHAR(16) NOT NULL DEFAULT 'restore',
  target_database_name VARCHAR(200) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'queued',
  expected_checksum_sha256 CHAR(64) NOT NULL,
  actual_checksum_sha256 CHAR(64) NOT NULL DEFAULT repeat('0',64),
  output TEXT NOT NULL DEFAULT '',
  error_message TEXT NOT NULL DEFAULT '',
  requested_by BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ,
  CONSTRAINT resource_restore_runs_mode_valid CHECK (mode IN ('restore','drill')),
  CONSTRAINT resource_restore_runs_status_valid CHECK (status IN ('queued','running','succeeded','failed')),
  CONSTRAINT resource_restore_runs_finished_state CHECK ((status IN ('queued','running') AND finished_at IS NULL) OR (status IN ('succeeded','failed') AND finished_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS resource_restore_runs_stack_idx
  ON resource_restore_runs(stack_id,started_at DESC,id DESC);
CREATE UNIQUE INDEX IF NOT EXISTS resource_restore_runs_one_active_target_idx
  ON resource_restore_runs(stack_id,target_database_name)
  WHERE status IN ('queued','running');
