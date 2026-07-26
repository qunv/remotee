CREATE TABLE IF NOT EXISTS firmware_file_share_bridge (
  firmware_share_id BIGINT PRIMARY KEY
    REFERENCES firmware_share_links(id) ON DELETE CASCADE,
  file_share_token VARCHAR(64) NOT NULL UNIQUE
    REFERENCES file_shares(token) ON DELETE CASCADE,
  artifact_id BIGINT NOT NULL
    REFERENCES firmware_artifacts(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS firmware_file_share_bridge_artifact_idx
  ON firmware_file_share_bridge(artifact_id, created_at DESC);
