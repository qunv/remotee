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
