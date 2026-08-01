-- Phase 2: versioned catalog installations, scheduled container tasks, public
-- Git Dockerfile builds, and a managed Caddy edge-proxy adapter.
ALTER TABLE docker_stacks
  ADD COLUMN IF NOT EXISTS catalog_slug VARCHAR(80) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS catalog_version VARCHAR(80) NOT NULL DEFAULT '';

ALTER TABLE docker_stack_sources
  ADD COLUMN IF NOT EXISTS build_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS dockerfile_path VARCHAR(500) NOT NULL DEFAULT 'Dockerfile',
  ADD COLUMN IF NOT EXISTS build_context VARCHAR(500) NOT NULL DEFAULT '.',
  ADD COLUMN IF NOT EXISTS build_service VARCHAR(120) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS image_repository VARCHAR(500) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS registry_username VARCHAR(200) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS registry_password_cipher BYTEA;

CREATE TABLE IF NOT EXISTS source_build_runs (
  id BIGSERIAL PRIMARY KEY,
  stack_id BIGINT NOT NULL REFERENCES docker_stacks(id) ON DELETE CASCADE,
  source_revision VARCHAR(128) NOT NULL DEFAULT '',
  idempotency_key VARCHAR(200) NOT NULL DEFAULT '',
  status VARCHAR(16) NOT NULL DEFAULT 'queued',
  image_reference TEXT NOT NULL DEFAULT '',
  image_digest VARCHAR(128) NOT NULL DEFAULT '',
  output TEXT NOT NULL DEFAULT '',
  error_message TEXT NOT NULL DEFAULT '',
  actor_id BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  claimed_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  CONSTRAINT source_build_runs_status_valid CHECK (status IN ('queued','running','succeeded','failed','cancelled')),
  CONSTRAINT source_build_runs_finished_state CHECK ((status IN ('queued','running') AND finished_at IS NULL) OR (status IN ('succeeded','failed','cancelled') AND finished_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS source_build_runs_queue_idx
  ON source_build_runs(started_at,id) WHERE status='queued';
CREATE INDEX IF NOT EXISTS source_build_runs_stack_idx
  ON source_build_runs(stack_id,started_at DESC,id DESC);
CREATE UNIQUE INDEX IF NOT EXISTS source_build_runs_idempotency_idx
  ON source_build_runs(stack_id,idempotency_key) WHERE idempotency_key<>'';

CREATE TABLE IF NOT EXISTS scheduled_container_tasks (
  id BIGSERIAL PRIMARY KEY,
  stack_id BIGINT NOT NULL REFERENCES docker_stacks(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  service_name VARCHAR(120) NOT NULL,
  command_json JSONB NOT NULL,
  cron_expression VARCHAR(120) NOT NULL,
  timezone VARCHAR(80) NOT NULL DEFAULT 'UTC',
  timeout_seconds INTEGER NOT NULL DEFAULT 300,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  next_run_at TIMESTAMPTZ NOT NULL,
  claimed_at TIMESTAMPTZ,
  created_by BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT scheduled_container_tasks_command_array CHECK (jsonb_typeof(command_json)='array' AND jsonb_array_length(command_json) BETWEEN 1 AND 64),
  CONSTRAINT scheduled_container_tasks_timeout_valid CHECK (timeout_seconds BETWEEN 1 AND 86400)
);
CREATE INDEX IF NOT EXISTS scheduled_container_tasks_due_idx
  ON scheduled_container_tasks(next_run_at,id) WHERE enabled=TRUE;

CREATE TABLE IF NOT EXISTS scheduled_container_task_runs (
  id BIGSERIAL PRIMARY KEY,
  task_id BIGINT NOT NULL REFERENCES scheduled_container_tasks(id) ON DELETE CASCADE,
  stack_id BIGINT NOT NULL REFERENCES docker_stacks(id) ON DELETE CASCADE,
  status VARCHAR(16) NOT NULL DEFAULT 'queued',
  container_id VARCHAR(128) NOT NULL DEFAULT '',
  exit_code INTEGER,
  output TEXT NOT NULL DEFAULT '',
  error_message TEXT NOT NULL DEFAULT '',
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  claimed_at TIMESTAMPTZ,
  cancel_requested_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  CONSTRAINT scheduled_container_task_runs_status_valid CHECK (status IN ('queued','running','succeeded','failed','cancelled')),
  CONSTRAINT scheduled_container_task_runs_finished_state CHECK ((status IN ('queued','running') AND finished_at IS NULL) OR (status IN ('succeeded','failed','cancelled') AND finished_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS scheduled_container_task_runs_queue_idx
  ON scheduled_container_task_runs(started_at,id) WHERE status='queued';
CREATE INDEX IF NOT EXISTS scheduled_container_task_runs_task_idx
  ON scheduled_container_task_runs(task_id,started_at DESC,id DESC);
CREATE UNIQUE INDEX IF NOT EXISTS scheduled_container_task_runs_active_idx
  ON scheduled_container_task_runs(task_id) WHERE status IN ('queued','running');

CREATE TABLE IF NOT EXISTS stack_routes (
  id BIGSERIAL PRIMARY KEY,
  stack_id BIGINT NOT NULL REFERENCES docker_stacks(id) ON DELETE CASCADE,
  domain VARCHAR(253) NOT NULL UNIQUE,
  service_name VARCHAR(120) NOT NULL DEFAULT '',
  target_port INTEGER NOT NULL,
  tls_mode VARCHAR(16) NOT NULL DEFAULT 'auto',
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  status VARCHAR(16) NOT NULL DEFAULT 'draft',
  certificate_status VARCHAR(32) NOT NULL DEFAULT 'not_requested',
  last_error TEXT NOT NULL DEFAULT '',
  created_by BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT stack_routes_port_valid CHECK (target_port BETWEEN 1 AND 65535),
  CONSTRAINT stack_routes_tls_valid CHECK (tls_mode IN ('off','auto','internal')),
  CONSTRAINT stack_routes_status_valid CHECK (status IN ('draft','applied','failed'))
);
CREATE INDEX IF NOT EXISTS stack_routes_stack_idx ON stack_routes(stack_id,created_at DESC,id DESC);

CREATE TABLE IF NOT EXISTS stack_edge_proxy_state (
  singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton),
  http_port INTEGER NOT NULL DEFAULT 80,
  https_port INTEGER NOT NULL DEFAULT 443,
  config_revision CHAR(64) NOT NULL DEFAULT repeat('0',64),
  applied_revision CHAR(64) NOT NULL DEFAULT repeat('0',64),
  status VARCHAR(16) NOT NULL DEFAULT 'idle',
  last_error TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT stack_edge_proxy_ports_valid CHECK (http_port BETWEEN 1 AND 65535 AND https_port BETWEEN 1 AND 65535 AND http_port<>https_port),
  CONSTRAINT stack_edge_proxy_status_valid CHECK (status IN ('idle','pending','applied','failed'))
);
INSERT INTO stack_edge_proxy_state(singleton) VALUES(TRUE) ON CONFLICT(singleton) DO NOTHING;
