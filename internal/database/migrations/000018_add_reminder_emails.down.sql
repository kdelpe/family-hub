BEGIN;
SET LOCAL lock_timeout = '5s';
DROP TABLE reminder_sends;
ALTER TABLE users DROP COLUMN email_stop_token, DROP COLUMN reminder_emails;
COMMIT;
