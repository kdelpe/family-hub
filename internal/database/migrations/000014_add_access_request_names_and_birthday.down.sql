BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE access_requests
  DROP COLUMN first_name,
  DROP COLUMN middle_name,
  DROP COLUMN last_name,
  DROP COLUMN nickname,
  DROP COLUMN birth_date;
COMMIT;
