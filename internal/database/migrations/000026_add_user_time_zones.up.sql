-- The time zone a login's device last reported, so the reminder email reaches each person at 8 am their time
-- (owner, 2026-12-18). NULL until they come back: the family's APP_TIMEZONE stands in.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE users ADD COLUMN time_zone TEXT CONSTRAINT users_time_zone_length CHECK (char_length(time_zone) <= 64);
COMMIT;
