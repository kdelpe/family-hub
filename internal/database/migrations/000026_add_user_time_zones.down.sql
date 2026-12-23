BEGIN;
SET LOCAL lock_timeout = '5s';
DROP INDEX reminder_sends_user_day;
ALTER TABLE users DROP COLUMN time_zone;
COMMIT;
