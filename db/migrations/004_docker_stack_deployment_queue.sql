-- Turn stack deployment history into a durable application-owned work queue and
-- add a generic transactional outbox for follow-up automation and delivery.
ALTER TABLE docker_stack_deployments
  DROP CONSTRAINT IF EXISTS docker_stack_deployments_status_valid,
  DROP CONSTRAINT IF EXISTS docker_stack_deployments_finished_state,
  DROP CONSTRAINT IF EXISTS docker_stack_deployments_attempt_valid,
  DROP CONSTRAINT IF EXISTS docker_stack_deployments_claimed_state;

ALTER TABLE docker_stack_deployments
  ALTER COLUMN status SET DEFAULT 'queued',
  ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(128) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS request_id VARCHAR(128) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS parent_deployment_id BIGINT REFERENCES docker_stack_deployments(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS attempt INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS available_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancel_requested_at TIMESTAMPTZ;

ALTER TABLE docker_stack_deployments
  ADD CONSTRAINT docker_stack_deployments_status_valid
    CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
  ADD CONSTRAINT docker_stack_deployments_finished_state
    CHECK (
      (status IN ('queued', 'running') AND finished_at IS NULL) OR
      (status IN ('succeeded', 'failed', 'cancelled') AND finished_at IS NOT NULL)
    ),
  ADD CONSTRAINT docker_stack_deployments_attempt_valid CHECK (attempt BETWEEN 1 AND 1000),
  ADD CONSTRAINT docker_stack_deployments_claimed_state
    CHECK (claimed_at IS NULL OR status IN ('running', 'succeeded', 'failed', 'cancelled'));

DROP INDEX IF EXISTS docker_stack_deployments_running_idx;
CREATE INDEX IF NOT EXISTS docker_stack_deployments_queue_idx
  ON docker_stack_deployments(available_at, started_at, id)
  WHERE status = 'queued';
CREATE INDEX IF NOT EXISTS docker_stack_deployments_active_stack_idx
  ON docker_stack_deployments(stack_id, status)
  WHERE status IN ('queued', 'running');
CREATE UNIQUE INDEX IF NOT EXISTS docker_stack_deployments_idempotency_idx
  ON docker_stack_deployments(stack_id, actor_id, idempotency_key)
  WHERE idempotency_key <> '';

CREATE TABLE IF NOT EXISTS event_outbox (
  id BIGSERIAL PRIMARY KEY,
  event_type VARCHAR(128) NOT NULL,
  aggregate_type VARCHAR(64) NOT NULL,
  aggregate_id VARCHAR(128) NOT NULL,
  schema_version SMALLINT NOT NULL DEFAULT 1,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status VARCHAR(16) NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  available_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  claimed_at TIMESTAMPTZ,
  published_at TIMESTAMPTZ,
  last_error TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT event_outbox_status_valid CHECK (status IN ('pending', 'publishing', 'published', 'dead')),
  CONSTRAINT event_outbox_attempts_valid CHECK (attempts BETWEEN 0 AND 1000)
);

CREATE INDEX IF NOT EXISTS event_outbox_pending_idx
  ON event_outbox(available_at, created_at, id)
  WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS event_outbox_aggregate_idx
  ON event_outbox(aggregate_type, aggregate_id, created_at DESC);
