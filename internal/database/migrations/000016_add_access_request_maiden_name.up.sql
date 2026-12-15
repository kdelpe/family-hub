-- Request access asks for a maiden name instead of a middle name (design-notes §3.2); older requests keep their middle name.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE access_requests
  ADD COLUMN maiden_name TEXT CHECK (maiden_name IS NULL OR btrim(maiden_name) <> '');
COMMIT;
