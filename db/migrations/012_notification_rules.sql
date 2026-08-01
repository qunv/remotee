-- Add observable suppression and retry metadata without weakening the durable
-- route/event idempotency introduced by 011.
ALTER TABLE notification_deliveries
  DROP CONSTRAINT IF EXISTS notification_deliveries_status_valid;
ALTER TABLE notification_deliveries
  ADD CONSTRAINT notification_deliveries_status_valid
  CHECK (status IN ('pending','sending','succeeded','failed','dead','suppressed'));
ALTER TABLE notification_deliveries
  ADD COLUMN IF NOT EXISTS severity VARCHAR(16) NOT NULL DEFAULT 'info',
  ADD COLUMN IF NOT EXISTS dedupe_key VARCHAR(512) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS suppressed_reason TEXT NOT NULL DEFAULT '';
ALTER TABLE notification_deliveries
  DROP CONSTRAINT IF EXISTS notification_deliveries_severity_valid;
ALTER TABLE notification_deliveries
  ADD CONSTRAINT notification_deliveries_severity_valid
  CHECK (severity IN ('info','warning','critical'));
CREATE INDEX IF NOT EXISTS notification_deliveries_dedupe_idx
  ON notification_deliveries(route_id,dedupe_key,created_at DESC)
  WHERE dedupe_key<>'' AND status IN ('pending','sending','succeeded');
