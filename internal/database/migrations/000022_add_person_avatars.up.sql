BEGIN;
SET LOCAL lock_timeout = '5s';
-- A person's profile picture: a confirmed photo, cropped square by the browser (§9.1).
ALTER TABLE persons ADD COLUMN avatar_media_id UUID REFERENCES media(id) ON DELETE SET NULL;
-- So purging a deleted photo (§9.3) finds its person without scanning the tree.
CREATE INDEX idx_persons_avatar ON persons(avatar_media_id) WHERE avatar_media_id IS NOT NULL;
COMMIT;
