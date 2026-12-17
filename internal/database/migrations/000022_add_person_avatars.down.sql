BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE persons DROP COLUMN avatar_media_id;
COMMIT;
