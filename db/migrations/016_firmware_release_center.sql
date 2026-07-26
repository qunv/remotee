ALTER TABLE build_history
  ADD COLUMN IF NOT EXISTS log_path TEXT,
  ADD COLUMN IF NOT EXISTS git_commit VARCHAR(64),
  ADD COLUMN IF NOT EXISTS checksum_sha256 CHAR(64);

CREATE TABLE IF NOT EXISTS firmware_artifacts (
  id BIGSERIAL PRIMARY KEY,
  build_id BIGINT NOT NULL REFERENCES build_history(id) ON DELETE CASCADE,
  builder_user_id BIGINT NOT NULL REFERENCES app_users(id),
  profile_id TEXT NOT NULL,
  firmware_version VARCHAR(128) NOT NULL,
  file_name TEXT NOT NULL,
  file_path TEXT NOT NULL UNIQUE,
  file_size BIGINT NOT NULL CHECK (file_size >= 0),
  checksum_sha256 CHAR(64) NOT NULL,
  signature TEXT,
  git_commit VARCHAR(64),
  git_dirty BOOLEAN NOT NULL DEFAULT FALSE,
  status VARCHAR(24) NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'testing', 'approved', 'released', 'rejected', 'rolled_back')),
  channel VARCHAR(24) NOT NULL DEFAULT 'development'
    CHECK (channel IN ('development', 'beta', 'stable')),
  release_notes TEXT NOT NULL DEFAULT '',
  approved_by BIGINT REFERENCES app_users(id),
  approved_at TIMESTAMPTZ,
  released_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS firmware_artifacts_profile_created_idx
ON firmware_artifacts(profile_id, created_at DESC);

CREATE INDEX IF NOT EXISTS firmware_artifacts_release_idx
ON firmware_artifacts(status, channel, created_at DESC);

CREATE TABLE IF NOT EXISTS firmware_approvals (
  id BIGSERIAL PRIMARY KEY,
  artifact_id BIGINT NOT NULL REFERENCES firmware_artifacts(id) ON DELETE CASCADE,
  reviewer_user_id BIGINT NOT NULL REFERENCES app_users(id),
  decision VARCHAR(16) NOT NULL CHECK (decision IN ('approved', 'rejected')),
  comment TEXT NOT NULL DEFAULT '',
  decided_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (artifact_id, reviewer_user_id)
);

CREATE TABLE IF NOT EXISTS firmware_share_links (
  id BIGSERIAL PRIMARY KEY,
  artifact_id BIGINT NOT NULL REFERENCES firmware_artifacts(id) ON DELETE CASCADE,
  created_by BIGINT NOT NULL REFERENCES app_users(id),
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS firmware_share_links_expiry_idx
ON firmware_share_links(expires_at) WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS firmware_device_state (
  device_id TEXT PRIMARY KEY,
  device_group TEXT NOT NULL DEFAULT 'default',
  current_artifact_id BIGINT REFERENCES firmware_artifacts(id) ON DELETE SET NULL,
  previous_artifact_id BIGINT REFERENCES firmware_artifacts(id) ON DELETE SET NULL,
  last_seen_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS firmware_deployments (
  id BIGSERIAL PRIMARY KEY,
  artifact_id BIGINT NOT NULL REFERENCES firmware_artifacts(id),
  created_by BIGINT NOT NULL REFERENCES app_users(id),
  device_group TEXT NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'scheduled', 'running', 'paused', 'completed', 'failed', 'rolled_back')),
  rollout_percent INTEGER NOT NULL DEFAULT 100 CHECK (rollout_percent BETWEEN 1 AND 100),
  rollback_artifact_id BIGINT REFERENCES firmware_artifacts(id),
  scheduled_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
