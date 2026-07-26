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
