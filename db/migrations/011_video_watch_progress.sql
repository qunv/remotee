CREATE TABLE IF NOT EXISTS video_watch_progress (
  user_id BIGINT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  file_revision TEXT NOT NULL,
  relative_path TEXT NOT NULL,
  position_seconds DOUBLE PRECISION NOT NULL DEFAULT 0,
  duration_seconds DOUBLE PRECISION NOT NULL DEFAULT 0,
  completed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, file_revision),
  CONSTRAINT video_watch_progress_position_nonnegative CHECK (position_seconds >= 0),
  CONSTRAINT video_watch_progress_duration_nonnegative CHECK (duration_seconds >= 0)
);

CREATE INDEX IF NOT EXISTS video_watch_progress_user_updated_idx
  ON video_watch_progress(user_id, updated_at DESC);

DROP TRIGGER IF EXISTS video_watch_progress_updated_at ON video_watch_progress;
CREATE TRIGGER video_watch_progress_updated_at
BEFORE UPDATE ON video_watch_progress
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
