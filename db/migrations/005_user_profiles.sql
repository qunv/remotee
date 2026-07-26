ALTER TABLE app_users
  ADD COLUMN IF NOT EXISTS date_of_birth DATE,
  ADD COLUMN IF NOT EXISTS hometown VARCHAR(160) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS description VARCHAR(2000) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS education VARCHAR(500) NOT NULL DEFAULT '';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'app_users_date_of_birth_range'
      AND conrelid = 'app_users'::regclass
  ) THEN
    ALTER TABLE app_users
      ADD CONSTRAINT app_users_date_of_birth_range
      CHECK (date_of_birth IS NULL OR date_of_birth >= DATE '1900-01-01');
  END IF;
END
$$;
