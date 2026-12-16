BEGIN;
SET LOCAL lock_timeout = '5s';
-- Wrong current passwords tried on an email change link; the link is void after 5.
ALTER TABLE auth_tokens ADD COLUMN wrong_passwords smallint NOT NULL DEFAULT 0;
COMMIT;
