BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE auth_tokens
  DROP CONSTRAINT auth_tokens_purpose_check,
  ADD CONSTRAINT auth_tokens_purpose_check CHECK (purpose IN ('invite', 'password_reset', 'email_change')),
  ADD COLUMN new_email TEXT CHECK (new_email = lower(new_email)),
  ADD CONSTRAINT auth_tokens_email_change_check CHECK ((purpose = 'email_change') = (new_email IS NOT NULL));
COMMIT;
