CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE IF NOT EXISTS file_index_state (
  volume_id VARCHAR(80) PRIMARY KEY,
  status VARCHAR(24) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'indexing', 'ready', 'error')),
  generation BIGINT NOT NULL DEFAULT 0,
  scanned_entries BIGINT NOT NULL DEFAULT 0,
  error_message TEXT NOT NULL DEFAULT '',
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS file_index (
  volume_id VARCHAR(80) NOT NULL,
  relative_path TEXT NOT NULL,
  parent_path TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  normalized_name TEXT GENERATED ALWAYS AS (lower(name)) STORED,
  normalized_path TEXT GENERATED ALWAYS AS (lower(relative_path)) STORED,
  extension VARCHAR(40) NOT NULL DEFAULT '',
  mime_group VARCHAR(24) NOT NULL DEFAULT 'file',
  is_directory BOOLEAN NOT NULL DEFAULT FALSE,
  size_bytes BIGINT NOT NULL DEFAULT 0 CHECK (size_bytes >= 0),
  modified_at TIMESTAMPTZ,
  device_id BIGINT NOT NULL DEFAULT 0,
  inode BIGINT NOT NULL DEFAULT 0,
  identity TEXT GENERATED ALWAYS AS (device_id::text || ':' || inode::text) STORED,
  scan_generation BIGINT NOT NULL DEFAULT 0,
  indexed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (volume_id, relative_path)
);

CREATE INDEX IF NOT EXISTS file_index_parent_name_idx
  ON file_index(volume_id, parent_path, is_directory DESC, normalized_name, relative_path);
CREATE INDEX IF NOT EXISTS file_index_modified_idx
  ON file_index(volume_id, modified_at DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS file_index_identity_idx
  ON file_index(volume_id, identity);
CREATE INDEX IF NOT EXISTS file_index_name_trgm_idx
  ON file_index USING GIN(normalized_name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS file_index_path_trgm_idx
  ON file_index USING GIN(normalized_path gin_trgm_ops);
