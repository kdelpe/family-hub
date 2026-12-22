BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE contact_requests DROP COLUMN note;
COMMIT;
