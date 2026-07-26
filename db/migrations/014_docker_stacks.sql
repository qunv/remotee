CREATE TABLE IF NOT EXISTS docker_stacks (
  id BIGSERIAL PRIMARY KEY,
  stack_key VARCHAR(63) NOT NULL UNIQUE,
  display_name VARCHAR(100) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  current_version_id BIGINT,
  deployed_version_id BIGINT,
  created_by BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT docker_stack_key_format CHECK (stack_key ~ '^[a-z0-9][a-z0-9_-]{1,62}$')
);

CREATE TABLE IF NOT EXISTS docker_stack_versions (
  id BIGSERIAL PRIMARY KEY,
  stack_id BIGINT NOT NULL REFERENCES docker_stacks(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  compose_yaml TEXT NOT NULL,
  environment_cipher BYTEA NOT NULL,
  secrets_cipher BYTEA NOT NULL,
  config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  note VARCHAR(200) NOT NULL DEFAULT '',
  created_by BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (stack_id, version_number)
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'docker_stacks_current_version_fk'
  ) THEN
    ALTER TABLE docker_stacks
      ADD CONSTRAINT docker_stacks_current_version_fk
      FOREIGN KEY (current_version_id) REFERENCES docker_stack_versions(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'docker_stacks_deployed_version_fk'
  ) THEN
    ALTER TABLE docker_stacks
      ADD CONSTRAINT docker_stacks_deployed_version_fk
      FOREIGN KEY (deployed_version_id) REFERENCES docker_stack_versions(id) ON DELETE SET NULL;
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS docker_stack_versions_stack_created_idx
  ON docker_stack_versions (stack_id, created_at DESC);

DROP TRIGGER IF EXISTS docker_stacks_updated_at ON docker_stacks;
CREATE TRIGGER docker_stacks_updated_at
BEFORE UPDATE ON docker_stacks
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
