CREATE TABLE IF NOT EXISTS managed_sites (
  id BIGSERIAL PRIMARY KEY,
  site_key VARCHAR(64) NOT NULL UNIQUE,
  display_name VARCHAR(100) NOT NULL,
  url VARCHAR(255),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT managed_sites_key_format CHECK (site_key ~ '^[a-z0-9][a-z0-9-]{1,63}$')
);

CREATE TABLE IF NOT EXISTS user_site_access (
  user_id BIGINT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  site_id BIGINT NOT NULL REFERENCES managed_sites(id) ON DELETE CASCADE,
  granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, site_id)
);

CREATE INDEX IF NOT EXISTS user_site_access_site_id_idx ON user_site_access(site_id);

DROP TRIGGER IF EXISTS managed_sites_updated_at ON managed_sites;
CREATE TRIGGER managed_sites_updated_at
BEFORE UPDATE ON managed_sites
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
