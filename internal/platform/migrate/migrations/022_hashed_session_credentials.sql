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
