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
