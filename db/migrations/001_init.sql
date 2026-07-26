-- Remotee initial PostgreSQL schema.
--
-- This migration is intentionally idempotent. It can bootstrap a fresh
-- database and can also consolidate a database created by the historical
-- migration set. Firmware release-center tables are removed from Remotee.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS remotee_schema_migrations (
  name TEXT PRIMARY KEY,
  checksum CHAR(64) NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DELETE FROM remotee_schema_migrations
WHERE name IN (
  '020_remotee_session_bridge.sql',
  '021_public_share_unlock_sessions.sql',
  '022_hashed_session_credentials.sql',
  '023_share_download_reservations.sql'
);

DROP TABLE IF EXISTS
  firmware_share_recipients,
  firmware_file_share_bridge,
  firmware_approvals,
  firmware_deployments,
  firmware_device_state,
  firmware_share_links,
  firmware_artifacts
CASCADE;
DROP SEQUENCE IF EXISTS firmware_artifacts_id_seq CASCADE;

-- -----------------------------------------------------------------------------
-- Users and audit log
-- -----------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'user_role') THEN
    CREATE TYPE user_role AS ENUM ('admin', 'operator', 'viewer');
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS app_users (
  id BIGSERIAL PRIMARY KEY,
  username VARCHAR(32) NOT NULL UNIQUE,
  display_name VARCHAR(80) NOT NULL,
  password_hash TEXT NOT NULL,
  role user_role NOT NULL DEFAULT 'viewer',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGSERIAL PRIMARY KEY,
  actor_id BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  action VARCHAR(64) NOT NULL,
  target VARCHAR(128) NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS app_users_updated_at ON app_users;
CREATE TRIGGER app_users_updated_at
BEFORE UPDATE ON app_users
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- -----------------------------------------------------------------------------
-- Managed sites and access control
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS managed_sites (
  id BIGSERIAL PRIMARY KEY,
  site_key VARCHAR(64) NOT NULL UNIQUE,
  display_name VARCHAR(100) NOT NULL,
  url VARCHAR(255),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT managed_sites_key_format CHECK (site_key ~ '^[a-z0-9][a-z0-9-]{1,63}$')
);

CREATE TABLE IF NOT EXISTS user_site_access (
  user_id BIGINT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  site_id BIGINT NOT NULL REFERENCES managed_sites(id) ON DELETE CASCADE,
  granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, site_id)
);

CREATE INDEX IF NOT EXISTS user_site_access_site_id_idx ON user_site_access(site_id);

DROP TRIGGER IF EXISTS managed_sites_updated_at ON managed_sites;
CREATE TRIGGER managed_sites_updated_at
BEFORE UPDATE ON managed_sites
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- -----------------------------------------------------------------------------
-- Public file shares
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS file_shares (
  token VARCHAR(64) PRIMARY KEY,
  relative_path VARCHAR(1024) NOT NULL,
  file_identity VARCHAR(128) NOT NULL,
  created_by BIGINT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS file_shares_expires_at_idx ON file_shares(expires_at);
CREATE INDEX IF NOT EXISTS file_shares_relative_path_idx ON file_shares(relative_path);

-- -----------------------------------------------------------------------------
-- Chat
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS chat_conversations (
  id BIGSERIAL PRIMARY KEY,
  name VARCHAR(100),
  is_group BOOLEAN NOT NULL DEFAULT FALSE,
  direct_key VARCHAR(80) UNIQUE,
  created_by BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chat_conversations_kind_check CHECK (
    (is_group = TRUE AND direct_key IS NULL) OR
    (is_group = FALSE AND direct_key IS NOT NULL)
  )
);

CREATE TABLE IF NOT EXISTS chat_members (
  conversation_id BIGINT NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  member_role VARCHAR(16) NOT NULL DEFAULT 'member',
  last_read_message_id BIGINT,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (conversation_id, user_id),
  CONSTRAINT chat_member_role_check CHECK (member_role IN ('owner', 'member'))
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id BIGSERIAL PRIMARY KEY,
  conversation_id BIGINT NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
  sender_id BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  content VARCHAR(4000) NOT NULL DEFAULT '',
  edited_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS chat_attachments (
  id BIGSERIAL PRIMARY KEY,
  message_id BIGINT NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  source VARCHAR(16) NOT NULL,
  storage_path VARCHAR(1200) NOT NULL,
  original_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(160) NOT NULL DEFAULT 'application/octet-stream',
  file_size BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chat_attachment_source_check CHECK (source IN ('upload', 'samba')),
  CONSTRAINT chat_attachment_size_check CHECK (file_size >= 0)
);

CREATE TABLE IF NOT EXISTS chat_message_hidden (
  message_id BIGINT NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  hidden_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (message_id, user_id)
);

CREATE INDEX IF NOT EXISTS chat_members_user_idx ON chat_members(user_id, conversation_id);
CREATE INDEX IF NOT EXISTS chat_messages_conversation_idx ON chat_messages(conversation_id, id DESC);
CREATE INDEX IF NOT EXISTS chat_attachments_message_idx ON chat_attachments(message_id);
CREATE INDEX IF NOT EXISTS chat_message_hidden_user_idx ON chat_message_hidden(user_id, message_id);

DROP TRIGGER IF EXISTS chat_conversations_updated_at ON chat_conversations;
CREATE TRIGGER chat_conversations_updated_at
BEFORE UPDATE ON chat_conversations
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS chat_messages_updated_at ON chat_messages;
CREATE TRIGGER chat_messages_updated_at
BEFORE UPDATE ON chat_messages
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- -----------------------------------------------------------------------------
-- User profiles
-- -----------------------------------------------------------------------------
ALTER TABLE app_users
  ADD COLUMN IF NOT EXISTS date_of_birth DATE,
  ADD COLUMN IF NOT EXISTS hometown VARCHAR(160) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS description VARCHAR(2000) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS education VARCHAR(500) NOT NULL DEFAULT '';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'app_users_date_of_birth_range'
      AND conrelid = 'app_users'::regclass
  ) THEN
    ALTER TABLE app_users
      ADD CONSTRAINT app_users_date_of_birth_range
      CHECK (date_of_birth IS NULL OR date_of_birth >= DATE '1900-01-01');
  END IF;
END
$$;

-- -----------------------------------------------------------------------------
-- Friendships
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_friendships (
  id BIGSERIAL PRIMARY KEY,
  requester_id BIGINT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  addressee_id BIGINT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  status VARCHAR(16) NOT NULL DEFAULT 'pending',
  accepted_at TIMESTAMPTZ,
  requester_seen_at TIMESTAMPTZ,
  requester_dismissed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT user_friendships_distinct_users CHECK (requester_id <> addressee_id),
  CONSTRAINT user_friendships_status_check CHECK (status IN ('pending', 'accepted')),
  CONSTRAINT user_friendships_acceptance_check CHECK (
    (status = 'pending' AND accepted_at IS NULL) OR
    (status = 'accepted' AND accepted_at IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS user_friendships_pair_idx
ON user_friendships (
  LEAST(requester_id, addressee_id),
  GREATEST(requester_id, addressee_id)
);

CREATE INDEX IF NOT EXISTS user_friendships_addressee_pending_idx
ON user_friendships (addressee_id, created_at DESC)
WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS user_friendships_requester_notice_idx
ON user_friendships (requester_id, accepted_at DESC)
WHERE status = 'accepted';

DROP TRIGGER IF EXISTS user_friendships_updated_at ON user_friendships;
CREATE TRIGGER user_friendships_updated_at
BEFORE UPDATE ON user_friendships
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- -----------------------------------------------------------------------------
-- Chat presence
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS chat_user_presence (
  user_id BIGINT PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
  activity_visible BOOLEAN NOT NULL DEFAULT TRUE,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT TO_TIMESTAMP(0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS chat_user_presence_online_idx
ON chat_user_presence(activity_visible, last_seen_at DESC);

DROP TRIGGER IF EXISTS chat_user_presence_updated_at ON chat_user_presence;
CREATE TRIGGER chat_user_presence_updated_at
BEFORE UPDATE ON chat_user_presence
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- -----------------------------------------------------------------------------
-- Build and download history
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS build_history (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES app_users(id),
  profile_id TEXT NOT NULL,
  build_mode VARCHAR(16) NOT NULL,
  firmware_version VARCHAR(128) NOT NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ,
  success BOOLEAN,
  exit_code INTEGER,
  status TEXT NOT NULL DEFAULT 'Running',
  output_path TEXT,
  output_size BIGINT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS download_history (
  id BIGSERIAL PRIMARY KEY,
  build_id BIGINT REFERENCES build_history(id) ON DELETE SET NULL,
  user_id BIGINT NOT NULL REFERENCES app_users(id),
  profile_id TEXT NOT NULL,
  firmware_version VARCHAR(128) NOT NULL,
  file_name TEXT NOT NULL,
  file_size BIGINT NOT NULL DEFAULT 0,
  downloaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS build_history_started_at_idx
ON build_history(started_at DESC);

CREATE INDEX IF NOT EXISTS download_history_downloaded_at_idx
ON download_history(downloaded_at DESC);

-- -----------------------------------------------------------------------------
-- Current build-history metadata and profile normalization
-- -----------------------------------------------------------------------------
ALTER TABLE build_history
  ADD COLUMN IF NOT EXISTS log_path TEXT,
  ADD COLUMN IF NOT EXISTS git_commit VARCHAR(64),
  ADD COLUMN IF NOT EXISTS checksum_sha256 CHAR(64);

UPDATE build_history SET profile_id = 'cloudmax' WHERE profile_id = 'ac6321-bd19';
UPDATE download_history SET profile_id = 'cloudmax' WHERE profile_id = 'ac6321-bd19';
UPDATE build_history SET profile_id = 'mini-select' WHERE profile_id = 'br1003';
UPDATE download_history SET profile_id = 'mini-select' WHERE profile_id = 'br1003';

-- -----------------------------------------------------------------------------
-- Application settings
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_preferences (
  user_id BIGINT PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT user_preferences_settings_object CHECK (jsonb_typeof(settings) = 'object')
);

CREATE TABLE IF NOT EXISTS server_settings (
  setting_key VARCHAR(64) PRIMARY KEY,
  value JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT server_settings_value_object CHECK (jsonb_typeof(value) = 'object')
);

DROP TRIGGER IF EXISTS user_preferences_updated_at ON user_preferences;
CREATE TRIGGER user_preferences_updated_at
BEFORE UPDATE ON user_preferences
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS server_settings_updated_at ON server_settings;
CREATE TRIGGER server_settings_updated_at
BEFORE UPDATE ON server_settings
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

INSERT INTO server_settings (setting_key, value)
VALUES ('application', '{"version":1}'::jsonb)
ON CONFLICT (setting_key) DO NOTHING;

-- -----------------------------------------------------------------------------
-- File-share statistics and download reservations
-- -----------------------------------------------------------------------------
ALTER TABLE file_shares
  ADD COLUMN IF NOT EXISTS download_count BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_downloaded_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'file_shares_download_count_nonnegative'
  ) THEN
    ALTER TABLE file_shares
      ADD CONSTRAINT file_shares_download_count_nonnegative CHECK (download_count >= 0);
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS file_shares_identity_history_idx
  ON file_shares(file_identity, created_at DESC);

CREATE INDEX IF NOT EXISTS file_shares_active_identity_idx
  ON file_shares(file_identity, expires_at DESC)
  WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS file_share_download_reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  share_token VARCHAR(64) NOT NULL REFERENCES file_shares(token) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '6 hours'
);

CREATE INDEX IF NOT EXISTS file_share_download_reservations_share_idx
  ON file_share_download_reservations(share_token, expires_at);
CREATE INDEX IF NOT EXISTS file_share_download_reservations_expiry_idx
  ON file_share_download_reservations(expires_at);

-- -----------------------------------------------------------------------------
-- Restricted file-share recipients
-- -----------------------------------------------------------------------------
ALTER TABLE file_shares
  ADD COLUMN IF NOT EXISTS access_scope VARCHAR(16) NOT NULL DEFAULT 'public';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'file_shares_access_scope_valid'
  ) THEN
    ALTER TABLE file_shares
      ADD CONSTRAINT file_shares_access_scope_valid
      CHECK (access_scope IN ('public', 'users'));
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS file_share_recipients (
  share_token VARCHAR(64) NOT NULL REFERENCES file_shares(token) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (share_token, user_id)
);

CREATE INDEX IF NOT EXISTS file_share_recipients_user_idx
  ON file_share_recipients(user_id, share_token);

-- -----------------------------------------------------------------------------
-- Video watch progress
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS video_watch_progress (
  user_id BIGINT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  file_revision TEXT NOT NULL,
  relative_path TEXT NOT NULL,
  position_seconds DOUBLE PRECISION NOT NULL DEFAULT 0,
  duration_seconds DOUBLE PRECISION NOT NULL DEFAULT 0,
  completed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, file_revision),
  CONSTRAINT video_watch_progress_position_nonnegative CHECK (position_seconds >= 0),
  CONSTRAINT video_watch_progress_duration_nonnegative CHECK (duration_seconds >= 0)
);

CREATE INDEX IF NOT EXISTS video_watch_progress_user_updated_idx
  ON video_watch_progress(user_id, updated_at DESC);

DROP TRIGGER IF EXISTS video_watch_progress_updated_at ON video_watch_progress;
CREATE TRIGGER video_watch_progress_updated_at
BEFORE UPDATE ON video_watch_progress
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- -----------------------------------------------------------------------------
-- Friend acceptance notifications
-- -----------------------------------------------------------------------------
ALTER TABLE user_friendships
ADD COLUMN IF NOT EXISTS requester_dismissed_at TIMESTAMPTZ;

-- -----------------------------------------------------------------------------
-- System metric history
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS system_metric_samples (
  sample_bucket BIGINT PRIMARY KEY,
  sampled_at TIMESTAMPTZ NOT NULL,
  cpu_usage DOUBLE PRECISION NOT NULL CHECK (cpu_usage >= 0 AND cpu_usage <= 100),
  memory_usage DOUBLE PRECISION NOT NULL CHECK (memory_usage >= 0 AND memory_usage <= 100),
  disk_load DOUBLE PRECISION NOT NULL CHECK (disk_load >= 0 AND disk_load <= 100),
  received_bytes_per_second BIGINT NOT NULL CHECK (received_bytes_per_second >= 0),
  transmitted_bytes_per_second BIGINT NOT NULL CHECK (transmitted_bytes_per_second >= 0)
);

CREATE INDEX IF NOT EXISTS system_metric_samples_sampled_at_idx
ON system_metric_samples (sampled_at DESC);

-- -----------------------------------------------------------------------------
-- Docker stacks
-- -----------------------------------------------------------------------------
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

-- -----------------------------------------------------------------------------
-- Security center
-- -----------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS account_sessions (
  session_key UUID PRIMARY KEY,
  token_hash CHAR(64) NOT NULL,
  user_id BIGINT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  ip_address INET NOT NULL,
  user_agent TEXT NOT NULL DEFAULT '',
  device_name VARCHAR(160) NOT NULL DEFAULT 'Thiết bị không xác định',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS account_sessions_token_hash_idx
  ON account_sessions(token_hash);
CREATE INDEX IF NOT EXISTS account_sessions_user_active_idx
  ON account_sessions(user_id, last_seen_at DESC)
  WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS account_sessions_expiry_idx ON account_sessions(expires_at);

CREATE TABLE IF NOT EXISTS security_notifications (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  kind VARCHAR(48) NOT NULL,
  title VARCHAR(160) NOT NULL,
  message TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT security_notifications_details_object CHECK (jsonb_typeof(details) = 'object')
);

CREATE INDEX IF NOT EXISTS security_notifications_user_unread_idx
  ON security_notifications(user_id, created_at DESC)
  WHERE read_at IS NULL;

CREATE TABLE IF NOT EXISTS api_tokens (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  name VARCHAR(100) NOT NULL,
  token_prefix VARCHAR(20) NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  scopes JSONB NOT NULL DEFAULT '[]'::jsonb,
  expires_at TIMESTAMPTZ NOT NULL,
  last_used_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT api_tokens_scopes_array CHECK (jsonb_typeof(scopes) = 'array')
);

CREATE INDEX IF NOT EXISTS api_tokens_user_active_idx
  ON api_tokens(user_id, created_at DESC)
  WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS admin_ip_allowlist (
  id BIGSERIAL PRIMARY KEY,
  cidr CIDR NOT NULL UNIQUE,
  label VARCHAR(100) NOT NULL DEFAULT '',
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_by BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS secrets_vault (
  id BIGSERIAL PRIMARY KEY,
  secret_name VARCHAR(64) NOT NULL UNIQUE,
  description VARCHAR(200) NOT NULL DEFAULT '',
  secret_cipher BYTEA NOT NULL,
  created_by BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT secrets_vault_name_format CHECK (secret_name ~ '^[A-Za-z][A-Za-z0-9._-]{1,63}$')
);

DROP TRIGGER IF EXISTS secrets_vault_updated_at ON secrets_vault;
CREATE TRIGGER secrets_vault_updated_at
BEFORE UPDATE ON secrets_vault
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE audit_logs
  ADD COLUMN IF NOT EXISTS previous_hash CHAR(64),
  ADD COLUMN IF NOT EXISTS entry_hash CHAR(64);

-- Existing application versions serialize audit inserts on the legacy lock;
-- new versions use the Remotee lock. Holding both transaction-scoped locks
-- keeps the hash-chain rebuild stable during an in-place consolidation.
DO $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('server_manager_audit_chain'));
  PERFORM pg_advisory_xact_lock(hashtext('remotee_audit_chain'));
END
$$;

DROP TRIGGER IF EXISTS audit_logs_append_only ON audit_logs;

DO $$
DECLARE
  item RECORD;
  previous_value TEXT := repeat('0', 64);
  hash_value TEXT;
BEGIN
  FOR item IN
    SELECT id, actor_id, action, target, details, created_at
    FROM audit_logs
    ORDER BY id
  LOOP
    hash_value := encode(digest(
      previous_value || '|' || item.id::text || '|' || COALESCE(item.actor_id::text, '') || '|' ||
      item.action || '|' || item.target || '|' || item.details::text || '|' || item.created_at::text,
      'sha256'), 'hex');
    UPDATE audit_logs
       SET previous_hash = previous_value,
           entry_hash = hash_value
     WHERE id = item.id;
    previous_value := hash_value;
  END LOOP;
END
$$;

UPDATE audit_logs SET previous_hash = repeat('0', 64) WHERE previous_hash IS NULL;
UPDATE audit_logs SET entry_hash = encode(digest(previous_hash || id::text, 'sha256'), 'hex') WHERE entry_hash IS NULL;
ALTER TABLE audit_logs ALTER COLUMN previous_hash SET NOT NULL;
ALTER TABLE audit_logs ALTER COLUMN entry_hash SET NOT NULL;

CREATE OR REPLACE FUNCTION append_audit_log(
  p_actor_id BIGINT,
  p_action VARCHAR,
  p_target VARCHAR,
  p_details JSONB
) RETURNS BIGINT AS $$
DECLARE
  next_id BIGINT;
  previous_value TEXT;
  hash_value TEXT;
  created_value TIMESTAMPTZ := clock_timestamp();
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('remotee_audit_chain'));
  SELECT COALESCE(entry_hash, repeat('0', 64))
    INTO previous_value
    FROM audit_logs
   ORDER BY id DESC
   LIMIT 1;
  previous_value := COALESCE(previous_value, repeat('0', 64));
  next_id := nextval(pg_get_serial_sequence('audit_logs', 'id'));
  hash_value := encode(digest(
    previous_value || '|' || next_id::text || '|' || COALESCE(p_actor_id::text, '') || '|' ||
    p_action || '|' || p_target || '|' || COALESCE(p_details, '{}'::jsonb)::text || '|' || created_value::text,
    'sha256'), 'hex');
  INSERT INTO audit_logs(id, actor_id, action, target, details, created_at, previous_hash, entry_hash)
  VALUES (next_id, p_actor_id, p_action, p_target, COALESCE(p_details, '{}'::jsonb), created_value, previous_value, hash_value);
  RETURN next_id;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION reject_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS audit_logs_append_only ON audit_logs;
CREATE TRIGGER audit_logs_append_only
BEFORE UPDATE OR DELETE ON audit_logs
FOR EACH ROW EXECUTE FUNCTION reject_audit_log_mutation();

-- -----------------------------------------------------------------------------
-- File index
-- -----------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE IF NOT EXISTS file_index_state (
  volume_id VARCHAR(80) PRIMARY KEY,
  status VARCHAR(24) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'indexing', 'ready', 'error')),
  generation BIGINT NOT NULL DEFAULT 0,
  scanned_entries BIGINT NOT NULL DEFAULT 0,
  error_message TEXT NOT NULL DEFAULT '',
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS file_index (
  volume_id VARCHAR(80) NOT NULL,
  relative_path TEXT NOT NULL,
  parent_path TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  normalized_name TEXT GENERATED ALWAYS AS (lower(name)) STORED,
  normalized_path TEXT GENERATED ALWAYS AS (lower(relative_path)) STORED,
  extension VARCHAR(40) NOT NULL DEFAULT '',
  mime_group VARCHAR(24) NOT NULL DEFAULT 'file',
  is_directory BOOLEAN NOT NULL DEFAULT FALSE,
  size_bytes BIGINT NOT NULL DEFAULT 0 CHECK (size_bytes >= 0),
  modified_at TIMESTAMPTZ,
  device_id BIGINT NOT NULL DEFAULT 0,
  inode BIGINT NOT NULL DEFAULT 0,
  identity TEXT GENERATED ALWAYS AS (device_id::text || ':' || inode::text) STORED,
  scan_generation BIGINT NOT NULL DEFAULT 0,
  indexed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (volume_id, relative_path)
);

CREATE INDEX IF NOT EXISTS file_index_parent_name_idx
  ON file_index(volume_id, parent_path, is_directory DESC, normalized_name, relative_path);
CREATE INDEX IF NOT EXISTS file_index_modified_idx
  ON file_index(volume_id, modified_at DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS file_index_identity_idx
  ON file_index(volume_id, identity);
CREATE INDEX IF NOT EXISTS file_index_name_trgm_idx
  ON file_index USING GIN(normalized_name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS file_index_path_trgm_idx
  ON file_index USING GIN(normalized_path gin_trgm_ops);

-- -----------------------------------------------------------------------------
-- Obsolete auto-build cleanup
-- -----------------------------------------------------------------------------
-- Remove obsolete runtime state while retaining build and firmware history.
DROP TABLE IF EXISTS auto_build_sessions;

DELETE FROM managed_sites
WHERE site_key = 'auto-build';

UPDATE server_settings
SET value = value - 'autoBuild'
WHERE setting_key = 'application'
  AND value ? 'autoBuild';

-- -----------------------------------------------------------------------------
-- Authenticated share unlock sessions
-- -----------------------------------------------------------------------------
ALTER TABLE account_sessions
  ADD COLUMN IF NOT EXISTS reauthenticated_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS share_unlock_sessions (
  session_key UUID NOT NULL REFERENCES account_sessions(session_key) ON DELETE CASCADE,
  share_token VARCHAR(64) NOT NULL REFERENCES file_shares(token) ON DELETE CASCADE,
  unlocked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (session_key, share_token)
);

CREATE INDEX IF NOT EXISTS share_unlock_sessions_expiry_idx
ON share_unlock_sessions(expires_at);

-- -----------------------------------------------------------------------------
-- Public share unlock sessions
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public_share_unlock_sessions (
  unlock_key UUID NOT NULL,
  share_token VARCHAR(64) NOT NULL REFERENCES file_shares(token) ON DELETE CASCADE,
  unlocked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (unlock_key, share_token)
);

CREATE INDEX IF NOT EXISTS public_share_unlock_sessions_expiry_idx
ON public_share_unlock_sessions(expires_at);

-- -----------------------------------------------------------------------------
-- Hashed session credentials
-- -----------------------------------------------------------------------------
ALTER TABLE account_sessions
  ADD COLUMN IF NOT EXISTS token_hash CHAR(64);

-- Legacy session_key values were bearer credentials and may have appeared in
-- logs, notifications, backups, or API responses. Revoke them instead of
-- deriving hashes that would keep those exposed credentials valid.
UPDATE account_sessions
SET token_hash = encode(gen_random_bytes(32), 'hex'),
    revoked_at = COALESCE(revoked_at, NOW())
WHERE token_hash IS NULL;

ALTER TABLE account_sessions
  ALTER COLUMN token_hash SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS account_sessions_token_hash_idx
  ON account_sessions(token_hash);

-- Unlock grants attached to revoked legacy sessions must not survive the
-- credential migration.
DELETE FROM share_unlock_sessions;

-- Remove bearer material copied into historical login notifications. Audit
-- records remain append-only, but all referenced legacy credentials above are
-- revoked and therefore unusable.
UPDATE security_notifications
SET details = details - 'sessionKey'
WHERE details ? 'sessionKey';
