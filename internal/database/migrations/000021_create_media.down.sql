BEGIN;
SET LOCAL lock_timeout = '5s';
DROP TABLE media_tags, media;
COMMIT;
