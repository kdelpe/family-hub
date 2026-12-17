BEGIN;
SET LOCAL lock_timeout = '5s';
-- A person's profile picture: a confirmed photo, cropped square by the browser (§9.1).
ALTER TABLE persons ADD COLUMN avatar_media_id UUID REFERENCES media(id) ON DELETE SET NULL;
COMMIT;
