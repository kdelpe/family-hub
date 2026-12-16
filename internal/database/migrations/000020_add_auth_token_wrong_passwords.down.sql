BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE auth_tokens DROP COLUMN wrong_passwords;
COMMIT;
