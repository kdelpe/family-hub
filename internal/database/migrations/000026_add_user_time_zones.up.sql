-- The time zone a login's device last reported, so the reminder email reaches each person at 8 am their time
-- (owner, 2026-12-18). The last one reported stands however long they stay away; never reported, APP_TIMEZONE.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE users ADD COLUMN time_zone TEXT CONSTRAINT users_time_zone_length CHECK (char_length(time_zone) <= 64);
-- The job reads each login's last send every 15 minutes; the key leads with day, so it needs its own.
CREATE INDEX reminder_sends_user_day ON reminder_sends (user_id, day);
COMMIT;
