-- Restore drills regularly prove that retained backup artifacts can be read,
-- verified, restored into an isolated database, and cleaned up afterwards.
CREATE TABLE IF NOT EXISTS resource_restore_drill_policies (
  id BIGSERIAL PRIMARY KEY,
  schedule_id BIGINT NOT NULL UNIQUE REFERENCES resource_backup_schedules(id) ON DELETE CASCADE,
  stack_id BIGINT NOT NULL REFERENCES docker_stacks(id) ON DELETE CASCADE,
  interval_minutes INTEGER NOT NULL DEFAULT 10080,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  next_run_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_run_at TIMESTAMPTZ,
  claimed_at TIMESTAMPTZ,
  created_by BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT resource_restore_drill_policies_interval_valid CHECK (interval_minutes BETWEEN 60 AND 525600)
);
CREATE INDEX IF NOT EXISTS resource_restore_drill_policies_due_idx
  ON resource_restore_drill_policies(enabled,next_run_at,id);
CREATE UNIQUE INDEX IF NOT EXISTS resource_restore_runs_one_active_schedule_idx
  ON resource_restore_runs(schedule_id)
  WHERE status IN ('queued','running');
