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
