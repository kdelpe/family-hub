BEGIN;
SET LOCAL lock_timeout = '5s';
DELETE FROM auth_tokens WHERE purpose = 'email_change';
ALTER TABLE auth_tokens
  DROP CONSTRAINT auth_tokens_email_change_check,
  DROP COLUMN new_email,
  DROP CONSTRAINT auth_tokens_purpose_check,
  ADD CONSTRAINT auth_tokens_purpose_check CHECK (purpose IN ('invite', 'password_reset'));
COMMIT;
