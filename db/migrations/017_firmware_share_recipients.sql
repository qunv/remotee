ALTER TABLE firmware_share_links
  ADD COLUMN IF NOT EXISTS access_scope VARCHAR(16) NOT NULL DEFAULT 'public';

CREATE TABLE IF NOT EXISTS firmware_share_recipients (
  share_id BIGINT NOT NULL REFERENCES firmware_share_links(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (share_id, user_id)
);

CREATE INDEX IF NOT EXISTS firmware_share_recipients_user_idx
  ON firmware_share_recipients(user_id, share_id);
