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
