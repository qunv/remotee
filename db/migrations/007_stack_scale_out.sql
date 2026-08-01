-- Phase 3: project/environment ownership, multi-server inventory, preview
-- environments, and short-lived container-terminal capabilities.
CREATE TABLE IF NOT EXISTS managed_projects (
  id BIGSERIAL PRIMARY KEY,
  project_key VARCHAR(63) NOT NULL UNIQUE,
  display_name VARCHAR(100) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  max_environments INTEGER NOT NULL DEFAULT 20,
  max_resources INTEGER NOT NULL DEFAULT 100,
  max_previews INTEGER NOT NULL DEFAULT 10,
  created_by BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT managed_projects_key_format CHECK (project_key ~ '^[a-z0-9][a-z0-9-]{1,62}$'),
  CONSTRAINT managed_projects_quota_valid CHECK (
    max_environments BETWEEN 1 AND 1000 AND max_resources BETWEEN 1 AND 10000 AND max_previews BETWEEN 0 AND 1000
  )
);

CREATE TABLE IF NOT EXISTS project_members (
  project_id BIGINT NOT NULL REFERENCES managed_projects(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  role VARCHAR(16) NOT NULL DEFAULT 'viewer',
  granted_by BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY(project_id,user_id),
  CONSTRAINT project_members_role_valid CHECK (role IN ('admin','operator','viewer'))
);
CREATE INDEX IF NOT EXISTS project_members_user_idx ON project_members(user_id,project_id);

CREATE TABLE IF NOT EXISTS managed_environments (
  id BIGSERIAL PRIMARY KEY,
  project_id BIGINT NOT NULL REFERENCES managed_projects(id) ON DELETE CASCADE,
  environment_key VARCHAR(63) NOT NULL,
  display_name VARCHAR(100) NOT NULL,
  kind VARCHAR(16) NOT NULL DEFAULT 'custom',
  naming_prefix VARCHAR(40) NOT NULL DEFAULT '',
  max_resources INTEGER NOT NULL DEFAULT 50,
  ephemeral BOOLEAN NOT NULL DEFAULT FALSE,
  created_by BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(project_id,environment_key),
  UNIQUE(id,project_id),
  CONSTRAINT managed_environments_key_format CHECK (environment_key ~ '^[a-z0-9][a-z0-9-]{1,62}$'),
  CONSTRAINT managed_environments_kind_valid CHECK (kind IN ('production','staging','custom','preview')),
  CONSTRAINT managed_environments_prefix_valid CHECK (naming_prefix = '' OR naming_prefix ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  CONSTRAINT managed_environments_quota_valid CHECK (max_resources BETWEEN 1 AND 10000)
);
CREATE INDEX IF NOT EXISTS managed_environments_project_idx ON managed_environments(project_id,kind,environment_key);

CREATE TABLE IF NOT EXISTS managed_servers (
  id BIGSERIAL PRIMARY KEY,
  server_key VARCHAR(63) NOT NULL UNIQUE,
  display_name VARCHAR(100) NOT NULL,
  server_type VARCHAR(16) NOT NULL DEFAULT 'agent',
  endpoint TEXT NOT NULL DEFAULT '',
  agent_token_cipher BYTEA,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  concurrency_limit INTEGER NOT NULL DEFAULT 4,
  timeout_seconds INTEGER NOT NULL DEFAULT 30,
  health_status VARCHAR(16) NOT NULL DEFAULT 'unknown',
  health_message TEXT NOT NULL DEFAULT '',
  last_checked_at TIMESTAMPTZ,
  created_by BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT managed_servers_key_format CHECK (server_key ~ '^[a-z0-9][a-z0-9-]{1,62}$'),
  CONSTRAINT managed_servers_type_valid CHECK (server_type IN ('local','agent')),
  CONSTRAINT managed_servers_endpoint_valid CHECK ((server_type='local' AND endpoint='') OR (server_type='agent' AND char_length(endpoint) BETWEEN 8 AND 2048)),
  CONSTRAINT managed_servers_limits_valid CHECK (concurrency_limit BETWEEN 1 AND 64 AND timeout_seconds BETWEEN 1 AND 600),
  CONSTRAINT managed_servers_health_valid CHECK (health_status IN ('unknown','healthy','unhealthy','disabled'))
);
CREATE INDEX IF NOT EXISTS managed_servers_health_idx ON managed_servers(enabled,health_status,last_checked_at);

INSERT INTO managed_projects(project_key,display_name,description,max_environments,max_resources,max_previews)
VALUES('default','Default project','Compatibility project for resources created before Phase 3.',100,10000,100)
ON CONFLICT(project_key) DO NOTHING;

INSERT INTO managed_environments(project_id,environment_key,display_name,kind,naming_prefix,max_resources)
SELECT id,'production','Production','production','',10000 FROM managed_projects WHERE project_key='default'
ON CONFLICT(project_id,environment_key) DO NOTHING;

INSERT INTO managed_servers(server_key,display_name,server_type,endpoint,enabled,concurrency_limit,timeout_seconds,health_status)
VALUES('local','Local Docker host','local','',TRUE,4,30,'healthy')
ON CONFLICT(server_key) DO NOTHING;

INSERT INTO project_members(project_id,user_id,role)
SELECT projects.id,users.id,users.role::text
FROM managed_projects projects CROSS JOIN app_users users
WHERE projects.project_key='default'
ON CONFLICT(project_id,user_id) DO NOTHING;

ALTER TABLE docker_stacks
  ADD COLUMN IF NOT EXISTS project_id BIGINT REFERENCES managed_projects(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS environment_id BIGINT,
  ADD COLUMN IF NOT EXISTS server_id BIGINT REFERENCES managed_servers(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS parent_stack_id BIGINT REFERENCES docker_stacks(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS preview_key VARCHAR(80) NOT NULL DEFAULT '';

UPDATE docker_stacks SET
  project_id=COALESCE(project_id,(SELECT id FROM managed_projects WHERE project_key='default')),
  environment_id=COALESCE(environment_id,(SELECT environments.id FROM managed_environments environments JOIN managed_projects projects ON projects.id=environments.project_id WHERE projects.project_key='default' AND environments.environment_key='production')),
  server_id=COALESCE(server_id,(SELECT id FROM managed_servers WHERE server_key='local'));

ALTER TABLE docker_stacks
  ALTER COLUMN project_id SET NOT NULL,
  ALTER COLUMN environment_id SET NOT NULL,
  ALTER COLUMN server_id SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='docker_stacks_environment_project_fk') THEN
    ALTER TABLE docker_stacks ADD CONSTRAINT docker_stacks_environment_project_fk
      FOREIGN KEY(environment_id,project_id) REFERENCES managed_environments(id,project_id) ON DELETE RESTRICT;
  END IF;
END
$$;
CREATE INDEX IF NOT EXISTS docker_stacks_scope_idx ON docker_stacks(project_id,environment_id,updated_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS docker_stacks_server_idx ON docker_stacks(server_id,updated_at DESC,id DESC);
CREATE UNIQUE INDEX IF NOT EXISTS docker_stacks_preview_key_idx ON docker_stacks(parent_stack_id,preview_key) WHERE preview_key<>'';

CREATE TABLE IF NOT EXISTS stack_preview_policies (
  stack_id BIGINT PRIMARY KEY REFERENCES docker_stacks(id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  provider VARCHAR(16) NOT NULL DEFAULT 'generic',
  hook_token_hash CHAR(64) NOT NULL UNIQUE,
  webhook_secret_cipher BYTEA NOT NULL,
  domain_suffix VARCHAR(253) NOT NULL DEFAULT '',
  service_name VARCHAR(120) NOT NULL DEFAULT '',
  target_port INTEGER NOT NULL DEFAULT 0,
  published_port_env VARCHAR(128) NOT NULL DEFAULT '',
  ttl_minutes INTEGER NOT NULL DEFAULT 1440,
  max_previews INTEGER NOT NULL DEFAULT 5,
  allow_forks BOOLEAN NOT NULL DEFAULT FALSE,
  secret_policy VARCHAR(16) NOT NULL DEFAULT 'none',
  callback_url TEXT NOT NULL DEFAULT '',
  callback_secret_cipher BYTEA,
  created_by BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT stack_preview_policies_provider_valid CHECK (provider IN ('generic','github','gitlab')),
  CONSTRAINT stack_preview_policies_port_valid CHECK (target_port BETWEEN 0 AND 65535),
  CONSTRAINT stack_preview_policies_ttl_valid CHECK (ttl_minutes BETWEEN 5 AND 10080),
  CONSTRAINT stack_preview_policies_quota_valid CHECK (max_previews BETWEEN 1 AND 100),
  CONSTRAINT stack_preview_policies_secret_valid CHECK (secret_policy IN ('none','inherit'))
);

CREATE TABLE IF NOT EXISTS stack_preview_environments (
  id BIGSERIAL PRIMARY KEY,
  policy_stack_id BIGINT NOT NULL REFERENCES stack_preview_policies(stack_id) ON DELETE CASCADE,
  preview_stack_id BIGINT REFERENCES docker_stacks(id) ON DELETE SET NULL,
  managed_environment_id BIGINT REFERENCES managed_environments(id) ON DELETE SET NULL,
  external_id VARCHAR(128) NOT NULL,
  environment_key VARCHAR(80) NOT NULL,
  source_revision VARCHAR(128) NOT NULL,
  source_namespace VARCHAR(300) NOT NULL DEFAULT '',
  forked BOOLEAN NOT NULL DEFAULT FALSE,
  domain VARCHAR(253) NOT NULL DEFAULT '',
  published_port INTEGER NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'queued',
  last_error TEXT NOT NULL DEFAULT '',
  callback_status VARCHAR(16) NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  next_check_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  claimed_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  closed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(policy_stack_id,external_id),
  UNIQUE(policy_stack_id,environment_key),
  CONSTRAINT stack_preview_environments_port_valid CHECK (published_port BETWEEN 1024 AND 65535),
  CONSTRAINT stack_preview_environments_status_valid CHECK (status IN ('queued','building','deploying','ready','failed','closing','closed','expired')),
  CONSTRAINT stack_preview_environments_callback_valid CHECK (callback_status IN ('pending','succeeded','failed','skipped'))
);
CREATE INDEX IF NOT EXISTS stack_preview_environments_due_idx ON stack_preview_environments(next_check_at,id) WHERE status IN ('queued','building','deploying','ready','failed','closing');
CREATE INDEX IF NOT EXISTS stack_preview_environments_stack_idx ON stack_preview_environments(policy_stack_id,updated_at DESC,id DESC);
ALTER TABLE stack_preview_environments DROP CONSTRAINT IF EXISTS stack_preview_environments_published_port_key;
CREATE UNIQUE INDEX IF NOT EXISTS stack_preview_environments_active_port_idx
  ON stack_preview_environments(published_port) WHERE status NOT IN ('closed','expired');

CREATE TABLE IF NOT EXISTS terminal_capabilities (
  id BIGSERIAL PRIMARY KEY,
  token_hash CHAR(64) NOT NULL UNIQUE,
  user_id BIGINT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  session_id UUID,
  stack_id BIGINT NOT NULL REFERENCES docker_stacks(id) ON DELETE CASCADE,
  server_id BIGINT NOT NULL REFERENCES managed_servers(id) ON DELETE RESTRICT,
  service_name VARCHAR(120) NOT NULL,
  container_id VARCHAR(128) NOT NULL,
  command_json JSONB NOT NULL DEFAULT '["sh"]'::jsonb,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT terminal_capabilities_command_valid CHECK (jsonb_typeof(command_json)='array' AND jsonb_array_length(command_json) BETWEEN 1 AND 16)
);
CREATE INDEX IF NOT EXISTS terminal_capabilities_expiry_idx ON terminal_capabilities(expires_at) WHERE consumed_at IS NULL;

CREATE TABLE IF NOT EXISTS terminal_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  capability_id BIGINT REFERENCES terminal_capabilities(id) ON DELETE SET NULL,
  user_id BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  stack_id BIGINT REFERENCES docker_stacks(id) ON DELETE SET NULL,
  server_id BIGINT REFERENCES managed_servers(id) ON DELETE SET NULL,
  service_name VARCHAR(120) NOT NULL,
  container_id VARCHAR(128) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'running',
  bytes_from_client BIGINT NOT NULL DEFAULT 0,
  bytes_to_client BIGINT NOT NULL DEFAULT 0,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ,
  close_reason VARCHAR(160) NOT NULL DEFAULT '',
  CONSTRAINT terminal_sessions_status_valid CHECK (status IN ('running','closed','expired','failed')),
  CONSTRAINT terminal_sessions_bytes_valid CHECK (bytes_from_client>=0 AND bytes_to_client>=0)
);
CREATE INDEX IF NOT EXISTS terminal_sessions_stack_idx ON terminal_sessions(stack_id,started_at DESC);
CREATE INDEX IF NOT EXISTS terminal_sessions_running_idx ON terminal_sessions(last_activity_at) WHERE status='running';

DROP TRIGGER IF EXISTS managed_projects_updated_at ON managed_projects;
CREATE TRIGGER managed_projects_updated_at BEFORE UPDATE ON managed_projects FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS managed_environments_updated_at ON managed_environments;
CREATE TRIGGER managed_environments_updated_at BEFORE UPDATE ON managed_environments FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS managed_servers_updated_at ON managed_servers;
CREATE TRIGGER managed_servers_updated_at BEFORE UPDATE ON managed_servers FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS stack_preview_policies_updated_at ON stack_preview_policies;
CREATE TRIGGER stack_preview_policies_updated_at BEFORE UPDATE ON stack_preview_policies FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS stack_preview_environments_updated_at ON stack_preview_environments;
CREATE TRIGGER stack_preview_environments_updated_at BEFORE UPDATE ON stack_preview_environments FOR EACH ROW EXECUTE FUNCTION set_updated_at();
