CREATE TABLE IF NOT EXISTS public_share_unlock_sessions (
  unlock_key UUID NOT NULL,
  share_token VARCHAR(64) NOT NULL REFERENCES file_shares(token) ON DELETE CASCADE,
  unlocked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (unlock_key, share_token)
);

CREATE INDEX IF NOT EXISTS public_share_unlock_sessions_expiry_idx
ON public_share_unlock_sessions(expires_at);
