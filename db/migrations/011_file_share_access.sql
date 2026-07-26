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
