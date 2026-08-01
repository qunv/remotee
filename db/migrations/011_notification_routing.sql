-- Durable provider-specific notification routing on top of the transactional
-- event outbox. Credentials remain encrypted in integration_profiles; routes
-- contain only non-secret destination and formatting configuration.
ALTER TABLE integration_profiles
  DROP CONSTRAINT IF EXISTS integration_profiles_kind_valid;
ALTER TABLE integration_profiles
  ADD CONSTRAINT integration_profiles_kind_valid
  CHECK (provider_kind IN ('github','gitlab','registry','s3','slack','telegram','smtp'));

CREATE TABLE IF NOT EXISTS notification_routes (
  id BIGSERIAL PRIMARY KEY,
  project_id BIGINT NOT NULL REFERENCES managed_projects(id) ON DELETE CASCADE,
  stack_id BIGINT REFERENCES docker_stacks(id) ON DELETE CASCADE,
  profile_id BIGINT NOT NULL REFERENCES integration_profiles(id) ON DELETE CASCADE,
  provider_kind VARCHAR(16) NOT NULL,
  name VARCHAR(120) NOT NULL,
  event_patterns TEXT[] NOT NULL DEFAULT ARRAY['deployment.*']::TEXT[],
  route_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_by BIGINT REFERENCES app_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT notification_routes_provider_valid CHECK (provider_kind IN ('slack','telegram','smtp')),
  CONSTRAINT notification_routes_name_valid CHECK (char_length(name) BETWEEN 2 AND 120),
  CONSTRAINT notification_routes_events_count CHECK (cardinality(event_patterns) BETWEEN 1 AND 32),
  CONSTRAINT notification_routes_config_object CHECK (jsonb_typeof(route_config)='object')
);
CREATE INDEX IF NOT EXISTS notification_routes_scope_idx
  ON notification_routes(project_id,stack_id,enabled,created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS notification_routes_profile_idx
  ON notification_routes(profile_id,enabled,id);

CREATE TABLE IF NOT EXISTS notification_deliveries (
  id BIGSERIAL PRIMARY KEY,
  route_id BIGINT NOT NULL REFERENCES notification_routes(id) ON DELETE CASCADE,
  outbox_event_id BIGINT NOT NULL REFERENCES event_outbox(id) ON DELETE CASCADE,
  status VARCHAR(16) NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  available_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  claimed_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  response_status INTEGER NOT NULL DEFAULT 0,
  response_body TEXT NOT NULL DEFAULT '',
  provider_message_id VARCHAR(255) NOT NULL DEFAULT '',
  last_error TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(route_id,outbox_event_id),
  CONSTRAINT notification_deliveries_status_valid CHECK (status IN ('pending','sending','succeeded','failed','dead')),
  CONSTRAINT notification_deliveries_attempts_valid CHECK (attempts BETWEEN 0 AND 1000),
  CONSTRAINT notification_deliveries_response_status_valid CHECK (response_status BETWEEN 0 AND 999)
);
CREATE INDEX IF NOT EXISTS notification_deliveries_pending_idx
  ON notification_deliveries(available_at,created_at,id) WHERE status IN ('pending','failed');
CREATE INDEX IF NOT EXISTS notification_deliveries_route_idx
  ON notification_deliveries(route_id,created_at DESC,id DESC);

DROP TRIGGER IF EXISTS notification_routes_updated_at ON notification_routes;
CREATE TRIGGER notification_routes_updated_at BEFORE UPDATE ON notification_routes
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
