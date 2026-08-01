-- Phase 4: stable external API boundaries, project/resource-scoped credentials,
-- reusable provider profiles, and versioned project webhook subscriptions.
CREATE TABLE IF NOT EXISTS api_token_project_scopes (
  token_id BIGINT NOT NULL REFERENCES api_tokens(id) ON DELETE CASCADE,
  project_id BIGINT NOT NULL REFERENCES managed_projects(id) ON DELETE CASCADE,
  access_role VARCHAR(16) NOT NULL DEFAULT 'viewer',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY(token_id,project_id),
  CONSTRAINT api_token_project_scopes_role_valid CHECK (access_role IN ('admin','operator','viewer'))
);
CREATE INDEX IF NOT EXISTS api_token_project_scopes_project_idx
  ON api_token_project_scopes(project_id,token_id);

CREATE TABLE IF NOT EXISTS api_token_stack_scopes (
  token_id BIGINT NOT NULL REFERENCES api_tokens(id) ON DELETE CASCADE,
  stack_id BIGINT NOT NULL REFERENCES docker_stacks(id) ON DELETE CASCADE,
  access_role VARCHAR(16) NOT NULL DEFAULT 'viewer',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY(token_id,stack_id),
  CONSTRAINT api_token_stack_scopes_role_valid CHECK (access_role IN ('admin','operator','viewer'))
);
CREATE INDEX IF NOT EXISTS api_token_stack_scopes_stack_idx
  ON api_token_stack_scopes(stack_id,token_id);

ALTER TABLE docker_stack_deployments
  ADD COLUMN IF NOT EXISTS idempotency_namespace VARCHAR(160) NOT NULL DEFAULT '';
CREATE UNIQUE INDEX IF NOT EXISTS docker_stack_deployments_external_idempotency_idx
  ON docker_stack_deployments(stack_id,idempotency_namespace,idempotency_key)
  WHERE idempotency_namespace<>'' AND idempotency_key<>'';

CREATE TABLE IF NOT EXISTS integration_profiles (
  id BIGSERIAL PRIMARY KEY,
  project_id BIGINT NOT NULL REFERENCES managed_projects(id) ON DELETE CASCADE,
  profile_key VARCHAR(100) NOT NULL,
  display_name VARCHAR(100) NOT NULL,
  provider_kind VARCHAR(16) NOT NULL,
  config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  credentials_cipher BYTEA NOT NULL DEFAULT ''::bytea,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  connection_status VARCHAR(20) NOT NULL DEFAULT 'configured',
  last_error TEXT NOT NULL DEFAULT '',
  created_by BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(project_id,profile_key),
  CONSTRAINT integration_profiles_kind_valid CHECK (provider_kind IN ('github','gitlab','registry','s3')),
  CONSTRAINT integration_profiles_key_valid CHECK (profile_key ~ '^[a-z0-9][a-z0-9-]{1,99}$'),
  CONSTRAINT integration_profiles_name_valid CHECK (char_length(display_name) BETWEEN 1 AND 100),
  CONSTRAINT integration_profiles_status_valid CHECK (connection_status IN ('configured','connected','error','disabled')),
  CONSTRAINT integration_profiles_config_object CHECK (jsonb_typeof(config_json)='object'),
  CONSTRAINT integration_profiles_error_length CHECK (char_length(last_error)<=8192)
);
CREATE INDEX IF NOT EXISTS integration_profiles_project_kind_idx
  ON integration_profiles(project_id,provider_kind,enabled,lower(display_name));

ALTER TABLE docker_stack_sources
  ADD COLUMN IF NOT EXISTS git_profile_id BIGINT REFERENCES integration_profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS registry_profile_id BIGINT REFERENCES integration_profiles(id) ON DELETE SET NULL;
ALTER TABLE resource_backup_schedules
  ADD COLUMN IF NOT EXISTS storage_profile_id BIGINT REFERENCES integration_profiles(id) ON DELETE SET NULL;

ALTER TABLE webhook_subscriptions
  ADD COLUMN IF NOT EXISTS project_id BIGINT REFERENCES managed_projects(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS api_version VARCHAR(16) NOT NULL DEFAULT 'v1';
UPDATE webhook_subscriptions subscriptions
SET project_id=stacks.project_id
FROM docker_stacks stacks
WHERE subscriptions.stack_id=stacks.id AND subscriptions.project_id IS NULL;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='webhook_subscriptions_scope_valid') THEN
    ALTER TABLE webhook_subscriptions ADD CONSTRAINT webhook_subscriptions_scope_valid
      CHECK (project_id IS NOT NULL OR stack_id IS NULL);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='webhook_subscriptions_version_valid') THEN
    ALTER TABLE webhook_subscriptions ADD CONSTRAINT webhook_subscriptions_version_valid
      CHECK (api_version IN ('v1'));
  END IF;
END
$$;
CREATE INDEX IF NOT EXISTS webhook_subscriptions_project_idx
  ON webhook_subscriptions(project_id,enabled,created_at DESC,id DESC);

CREATE TABLE IF NOT EXISTS external_api_requests (
  id BIGSERIAL PRIMARY KEY,
  token_id BIGINT REFERENCES api_tokens(id) ON DELETE SET NULL,
  actor_id BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  project_id BIGINT REFERENCES managed_projects(id) ON DELETE SET NULL,
  stack_id BIGINT REFERENCES docker_stacks(id) ON DELETE SET NULL,
  request_id VARCHAR(128) NOT NULL DEFAULT '',
  idempotency_key VARCHAR(128) NOT NULL DEFAULT '',
  operation VARCHAR(100) NOT NULL,
  method VARCHAR(8) NOT NULL,
  path TEXT NOT NULL,
  response_status INTEGER NOT NULL DEFAULT 0,
  resource_type VARCHAR(40) NOT NULL DEFAULT '',
  resource_id VARCHAR(128) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT external_api_requests_status_valid CHECK (response_status BETWEEN 0 AND 599),
  CONSTRAINT external_api_requests_method_valid CHECK (method IN ('GET','POST','PUT','PATCH','DELETE'))
);
CREATE INDEX IF NOT EXISTS external_api_requests_project_idx
  ON external_api_requests(project_id,created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS external_api_requests_token_idx
  ON external_api_requests(token_id,created_at DESC,id DESC);

DROP TRIGGER IF EXISTS integration_profiles_updated_at ON integration_profiles;
CREATE TRIGGER integration_profiles_updated_at BEFORE UPDATE ON integration_profiles
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS integration_connection_states (
  id BIGSERIAL PRIMARY KEY,
  profile_id BIGINT NOT NULL REFERENCES integration_profiles(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  state_hash CHAR(64) NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS integration_connection_states_expiry_idx
  ON integration_connection_states(expires_at) WHERE used_at IS NULL;
