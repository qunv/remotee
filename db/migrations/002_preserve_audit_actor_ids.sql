-- Audit records are immutable and their hash includes actor_id. Keeping a
-- foreign key with ON DELETE SET NULL makes user deletion attempt to mutate an
-- existing audit row, which is correctly rejected by the append-only trigger.
-- Retain actor_id as a historical identifier instead of rewriting the log.
ALTER TABLE audit_logs
  DROP CONSTRAINT IF EXISTS audit_logs_actor_id_fkey;

COMMENT ON COLUMN audit_logs.actor_id IS
  'Immutable historical app_users.id; intentionally retained after account deletion.';
