BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE stories DROP COLUMN revision;
COMMIT;
