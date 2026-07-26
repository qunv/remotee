CREATE TABLE IF NOT EXISTS system_metric_samples (
  sample_bucket BIGINT PRIMARY KEY,
  sampled_at TIMESTAMPTZ NOT NULL,
  cpu_usage DOUBLE PRECISION NOT NULL CHECK (cpu_usage >= 0 AND cpu_usage <= 100),
  memory_usage DOUBLE PRECISION NOT NULL CHECK (memory_usage >= 0 AND memory_usage <= 100),
  disk_load DOUBLE PRECISION NOT NULL CHECK (disk_load >= 0 AND disk_load <= 100),
  received_bytes_per_second BIGINT NOT NULL CHECK (received_bytes_per_second >= 0),
  transmitted_bytes_per_second BIGINT NOT NULL CHECK (transmitted_bytes_per_second >= 0)
);

CREATE INDEX IF NOT EXISTS system_metric_samples_sampled_at_idx
ON system_metric_samples (sampled_at DESC);
