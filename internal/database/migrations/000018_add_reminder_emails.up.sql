-- The daily reminder email (architecture §5.3): on unless the member turns it off, a stop link per login, and
-- a row per login per day, claimed before its send, so a restart mails only those not yet mailed.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE users
  ADD COLUMN reminder_emails BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN email_stop_token UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE;

CREATE TABLE reminder_sends (
  day     DATE NOT NULL,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (day, user_id)
);
COMMIT;
