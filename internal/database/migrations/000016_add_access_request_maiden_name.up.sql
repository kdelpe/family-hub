-- The form asks for a maiden name in place of a middle name (§5); older requests keep their middle name.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE access_requests
  ADD COLUMN maiden_name TEXT CHECK (maiden_name IS NULL OR btrim(maiden_name) <> '');
COMMIT;
