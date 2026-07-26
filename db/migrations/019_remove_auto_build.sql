-- Remove obsolete runtime state while retaining build and firmware history.
DROP TABLE IF EXISTS auto_build_sessions;

DELETE FROM managed_sites
WHERE site_key = 'auto-build';

UPDATE server_settings
SET value = value - 'autoBuild'
WHERE setting_key = 'application'
  AND value ? 'autoBuild';
