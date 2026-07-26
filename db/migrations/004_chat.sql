CREATE TABLE IF NOT EXISTS chat_conversations (
  id BIGSERIAL PRIMARY KEY,
  name VARCHAR(100),
  is_group BOOLEAN NOT NULL DEFAULT FALSE,
  direct_key VARCHAR(80) UNIQUE,
  created_by BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chat_conversations_kind_check CHECK (
    (is_group = TRUE AND direct_key IS NULL) OR
    (is_group = FALSE AND direct_key IS NOT NULL)
  )
);

CREATE TABLE IF NOT EXISTS chat_members (
  conversation_id BIGINT NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  member_role VARCHAR(16) NOT NULL DEFAULT 'member',
  last_read_message_id BIGINT,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (conversation_id, user_id),
  CONSTRAINT chat_member_role_check CHECK (member_role IN ('owner', 'member'))
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id BIGSERIAL PRIMARY KEY,
  conversation_id BIGINT NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
  sender_id BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  content VARCHAR(4000) NOT NULL DEFAULT '',
  edited_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS chat_attachments (
  id BIGSERIAL PRIMARY KEY,
  message_id BIGINT NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  source VARCHAR(16) NOT NULL,
  storage_path VARCHAR(1200) NOT NULL,
  original_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(160) NOT NULL DEFAULT 'application/octet-stream',
  file_size BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chat_attachment_source_check CHECK (source IN ('upload', 'samba')),
  CONSTRAINT chat_attachment_size_check CHECK (file_size >= 0)
);

CREATE TABLE IF NOT EXISTS chat_message_hidden (
  message_id BIGINT NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  hidden_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (message_id, user_id)
);

CREATE INDEX IF NOT EXISTS chat_members_user_idx ON chat_members(user_id, conversation_id);
CREATE INDEX IF NOT EXISTS chat_messages_conversation_idx ON chat_messages(conversation_id, id DESC);
CREATE INDEX IF NOT EXISTS chat_attachments_message_idx ON chat_attachments(message_id);
CREATE INDEX IF NOT EXISTS chat_message_hidden_user_idx ON chat_message_hidden(user_id, message_id);

DROP TRIGGER IF EXISTS chat_conversations_updated_at ON chat_conversations;
CREATE TRIGGER chat_conversations_updated_at
BEFORE UPDATE ON chat_conversations
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS chat_messages_updated_at ON chat_messages;
CREATE TRIGGER chat_messages_updated_at
BEFORE UPDATE ON chat_messages
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
