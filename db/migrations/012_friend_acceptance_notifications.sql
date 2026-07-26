ALTER TABLE user_friendships
ADD COLUMN IF NOT EXISTS requester_dismissed_at TIMESTAMPTZ;
