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
  PERFORM pg_advisory_xact_lock(hashtext('server_manager_audit_chain'));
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
