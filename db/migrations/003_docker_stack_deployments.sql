-- Persist one bounded, secret-redacted record for every operation that changes
-- the deployed artifact of a managed Compose stack.
CREATE TABLE IF NOT EXISTS docker_stack_deployments (
  id BIGSERIAL PRIMARY KEY,
  stack_id BIGINT NOT NULL REFERENCES docker_stacks(id) ON DELETE CASCADE,
  version_id BIGINT REFERENCES docker_stack_versions(id) ON DELETE SET NULL,
  action VARCHAR(32) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'running',
  output TEXT NOT NULL DEFAULT '',
  error_message TEXT NOT NULL DEFAULT '',
  actor_id BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ,
  CONSTRAINT docker_stack_deployments_action_format
    CHECK (action ~ '^[a-z][a-z0-9._-]{1,31}$'),
  CONSTRAINT docker_stack_deployments_status_valid
    CHECK (status IN ('running', 'succeeded', 'failed')),
  CONSTRAINT docker_stack_deployments_finished_state
    CHECK (
      (status = 'running' AND finished_at IS NULL) OR
      (status IN ('succeeded', 'failed') AND finished_at IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS docker_stack_deployments_stack_started_idx
  ON docker_stack_deployments(stack_id, started_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS docker_stack_deployments_running_idx
  ON docker_stack_deployments(started_at)
  WHERE status = 'running';
