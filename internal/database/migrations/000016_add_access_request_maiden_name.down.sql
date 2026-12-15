BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE access_requests DROP COLUMN maiden_name;
COMMIT;
