CREATE TABLE IF NOT EXISTS chat_user_presence (
  user_id BIGINT PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
  activity_visible BOOLEAN NOT NULL DEFAULT TRUE,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT TO_TIMESTAMP(0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS chat_user_presence_online_idx
ON chat_user_presence(activity_visible, last_seen_at DESC);

DROP TRIGGER IF EXISTS chat_user_presence_updated_at ON chat_user_presence;
CREATE TRIGGER chat_user_presence_updated_at
BEFORE UPDATE ON chat_user_presence
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
