-- Phase 1: Git-triggered deployments, webhook notification delivery, health
-- incidents, and scheduled logical database backups.
ALTER TABLE docker_stack_deployments
  ADD COLUMN IF NOT EXISTS source_type VARCHAR(32) NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS source_revision VARCHAR(128) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS source_author VARCHAR(200) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS source_message TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS docker_stack_sources (
  stack_id BIGINT PRIMARY KEY REFERENCES docker_stacks(id) ON DELETE CASCADE,
  repository_url TEXT NOT NULL,
  branch VARCHAR(200) NOT NULL DEFAULT 'main',
  compose_path VARCHAR(500) NOT NULL DEFAULT 'compose.yaml',
  hook_token_hash CHAR(64) NOT NULL UNIQUE,
  webhook_secret_cipher BYTEA NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_by BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  last_revision VARCHAR(128) NOT NULL DEFAULT '',
  last_author VARCHAR(200) NOT NULL DEFAULT '',
  last_message TEXT NOT NULL DEFAULT '',
  last_received_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT docker_stack_sources_repository_url_length CHECK (char_length(repository_url) BETWEEN 1 AND 2048)
);

CREATE TABLE IF NOT EXISTS webhook_subscriptions (
  id BIGSERIAL PRIMARY KEY,
  stack_id BIGINT REFERENCES docker_stacks(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  target_url TEXT NOT NULL,
  secret_cipher BYTEA NOT NULL,
  event_patterns TEXT[] NOT NULL DEFAULT ARRAY['deployment.*']::TEXT[],
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_by BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT webhook_subscriptions_target_length CHECK (char_length(target_url) BETWEEN 1 AND 2048),
  CONSTRAINT webhook_subscriptions_events_count CHECK (cardinality(event_patterns) BETWEEN 1 AND 32)
);

CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id BIGSERIAL PRIMARY KEY,
  subscription_id BIGINT NOT NULL REFERENCES webhook_subscriptions(id) ON DELETE CASCADE,
  outbox_event_id BIGINT NOT NULL REFERENCES event_outbox(id) ON DELETE CASCADE,
  status VARCHAR(16) NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  available_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  claimed_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  response_status INTEGER NOT NULL DEFAULT 0,
  response_body TEXT NOT NULL DEFAULT '',
  last_error TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(subscription_id,outbox_event_id),
  CONSTRAINT webhook_deliveries_status_valid CHECK (status IN ('pending','sending','succeeded','failed','dead')),
  CONSTRAINT webhook_deliveries_attempts_valid CHECK (attempts BETWEEN 0 AND 1000)
);
CREATE INDEX IF NOT EXISTS webhook_deliveries_pending_idx
  ON webhook_deliveries(available_at,created_at,id) WHERE status IN ('pending','failed');
CREATE INDEX IF NOT EXISTS webhook_deliveries_subscription_idx
  ON webhook_deliveries(subscription_id,created_at DESC);

CREATE TABLE IF NOT EXISTS stack_health_policies (
  stack_id BIGINT PRIMARY KEY REFERENCES docker_stacks(id) ON DELETE CASCADE,
  mode VARCHAR(16) NOT NULL DEFAULT 'docker',
  service_name VARCHAR(120) NOT NULL DEFAULT '',
  endpoint_url TEXT NOT NULL DEFAULT '',
  interval_seconds INTEGER NOT NULL DEFAULT 30,
  timeout_seconds INTEGER NOT NULL DEFAULT 5,
  failure_threshold INTEGER NOT NULL DEFAULT 3,
  recovery_threshold INTEGER NOT NULL DEFAULT 2,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  consecutive_successes INTEGER NOT NULL DEFAULT 0,
  next_check_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  claimed_at TIMESTAMPTZ,
  last_checked_at TIMESTAMPTZ,
  last_status VARCHAR(16) NOT NULL DEFAULT 'unknown',
  last_error TEXT NOT NULL DEFAULT '',
  created_by BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT stack_health_policies_mode_valid CHECK (mode IN ('docker','http')),
  CONSTRAINT stack_health_policies_interval_valid CHECK (interval_seconds BETWEEN 10 AND 86400),
  CONSTRAINT stack_health_policies_timeout_valid CHECK (timeout_seconds BETWEEN 1 AND 60),
  CONSTRAINT stack_health_policies_thresholds_valid CHECK (failure_threshold BETWEEN 1 AND 20 AND recovery_threshold BETWEEN 1 AND 20)
);
CREATE INDEX IF NOT EXISTS stack_health_policies_due_idx
  ON stack_health_policies(next_check_at,stack_id) WHERE enabled=TRUE;

CREATE TABLE IF NOT EXISTS stack_health_incidents (
  id BIGSERIAL PRIMARY KEY,
  stack_id BIGINT NOT NULL REFERENCES docker_stacks(id) ON DELETE CASCADE,
  policy_stack_id BIGINT NOT NULL REFERENCES stack_health_policies(stack_id) ON DELETE CASCADE,
  status VARCHAR(16) NOT NULL DEFAULT 'open',
  cause TEXT NOT NULL,
  opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ,
  last_observed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT stack_health_incidents_status_valid CHECK (status IN ('open','resolved')),
  CONSTRAINT stack_health_incidents_resolved_state CHECK ((status='open' AND resolved_at IS NULL) OR (status='resolved' AND resolved_at IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS stack_health_incidents_one_open_idx
  ON stack_health_incidents(stack_id) WHERE status='open';
CREATE INDEX IF NOT EXISTS stack_health_incidents_history_idx
  ON stack_health_incidents(stack_id,opened_at DESC,id DESC);

CREATE TABLE IF NOT EXISTS resource_backup_schedules (
  id BIGSERIAL PRIMARY KEY,
  stack_id BIGINT NOT NULL REFERENCES docker_stacks(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  engine VARCHAR(16) NOT NULL,
  service_name VARCHAR(120) NOT NULL,
  network_name VARCHAR(200) NOT NULL,
  database_name VARCHAR(200) NOT NULL,
  database_user VARCHAR(200) NOT NULL,
  password_secret_name VARCHAR(128) NOT NULL,
  database_host VARCHAR(200) NOT NULL,
  database_port INTEGER NOT NULL,
  interval_minutes INTEGER NOT NULL DEFAULT 1440,
  retention_count INTEGER NOT NULL DEFAULT 7,
  destination_type VARCHAR(16) NOT NULL DEFAULT 'local',
  destination_config_cipher BYTEA NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  next_run_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  claimed_at TIMESTAMPTZ,
  last_run_at TIMESTAMPTZ,
  created_by BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT resource_backup_schedules_engine_valid CHECK (engine IN ('postgres','mysql','mariadb','mongodb')),
  CONSTRAINT resource_backup_schedules_destination_valid CHECK (destination_type IN ('local','s3')),
  CONSTRAINT resource_backup_schedules_port_valid CHECK (database_port BETWEEN 1 AND 65535),
  CONSTRAINT resource_backup_schedules_interval_valid CHECK (interval_minutes BETWEEN 5 AND 525600),
  CONSTRAINT resource_backup_schedules_retention_valid CHECK (retention_count BETWEEN 1 AND 365)
);
CREATE INDEX IF NOT EXISTS resource_backup_schedules_due_idx
  ON resource_backup_schedules(next_run_at,id) WHERE enabled=TRUE;

CREATE TABLE IF NOT EXISTS resource_backup_runs (
  id BIGSERIAL PRIMARY KEY,
  schedule_id BIGINT NOT NULL REFERENCES resource_backup_schedules(id) ON DELETE CASCADE,
  stack_id BIGINT NOT NULL REFERENCES docker_stacks(id) ON DELETE CASCADE,
  status VARCHAR(16) NOT NULL DEFAULT 'queued',
  object_key TEXT NOT NULL DEFAULT '',
  local_path TEXT NOT NULL DEFAULT '',
  size_bytes BIGINT NOT NULL DEFAULT 0,
  checksum_sha256 CHAR(64) NOT NULL DEFAULT repeat('0',64),
  output TEXT NOT NULL DEFAULT '',
  error_message TEXT NOT NULL DEFAULT '',
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ,
  CONSTRAINT resource_backup_runs_status_valid CHECK (status IN ('queued','running','succeeded','failed')),
  CONSTRAINT resource_backup_runs_finished_state CHECK ((status IN ('queued','running') AND finished_at IS NULL) OR (status IN ('succeeded','failed') AND finished_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS resource_backup_runs_schedule_idx
  ON resource_backup_runs(schedule_id,started_at DESC,id DESC);
