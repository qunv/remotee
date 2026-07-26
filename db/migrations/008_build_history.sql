CREATE TABLE IF NOT EXISTS build_history (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES app_users(id),
  profile_id TEXT NOT NULL,
  build_mode VARCHAR(16) NOT NULL,
  firmware_version VARCHAR(128) NOT NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ,
  success BOOLEAN,
  exit_code INTEGER,
  status TEXT NOT NULL DEFAULT 'Running',
  output_path TEXT,
  output_size BIGINT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS download_history (
  id BIGSERIAL PRIMARY KEY,
  build_id BIGINT REFERENCES build_history(id) ON DELETE SET NULL,
  user_id BIGINT NOT NULL REFERENCES app_users(id),
  profile_id TEXT NOT NULL,
  firmware_version VARCHAR(128) NOT NULL,
  file_name TEXT NOT NULL,
  file_size BIGINT NOT NULL DEFAULT 0,
  downloaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS build_history_started_at_idx
ON build_history(started_at DESC);

CREATE INDEX IF NOT EXISTS download_history_downloaded_at_idx
ON download_history(downloaded_at DESC);
