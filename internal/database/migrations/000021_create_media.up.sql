BEGIN;
SET LOCAL lock_timeout = '5s';
-- Photos and, later, videos (architecture §3, §9). Bytes live in the bucket; a row is pending until the upload is
-- checked there.
CREATE TABLE media (
  id                 UUID PRIMARY KEY DEFAULT uuidv7(),
  event_id           UUID REFERENCES events(id) ON DELETE SET NULL,
  uploader_id        UUID REFERENCES users(id)  ON DELETE SET NULL,
  kind               TEXT NOT NULL CHECK (kind IN ('photo','video')),
  for_story          BOOLEAN NOT NULL DEFAULT false,
  storage_key        TEXT NOT NULL UNIQUE,
  original_filename  TEXT,
  mime_type          TEXT NOT NULL,
  size_bytes         BIGINT NOT NULL CHECK (size_bytes > 0),
  -- The browser-made display copy of a photo (§9.1), checked at confirm like the original.
  display_size_bytes BIGINT CHECK (display_size_bytes > 0),
  caption            TEXT,
  status             TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','ready','failed')),
  processing_status  TEXT NOT NULL DEFAULT 'none'
                     CHECK (processing_status IN ('none','queued','processing','done','failed')),
  variants           JSONB NOT NULL DEFAULT '{}',
  width              INT,
  height             INT,
  duration_seconds   INT,
  taken_on           DATE,
  taken_on_precision TEXT CHECK (taken_on_precision IN ('day','month','year','circa')),
  confirmed_at       TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at         TIMESTAMPTZ,
  CONSTRAINT media_taken_pair CHECK ((taken_on IS NULL) = (taken_on_precision IS NULL))
);
CREATE INDEX idx_media_event   ON media(event_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_media_recent  ON media(created_at DESC) WHERE deleted_at IS NULL AND status = 'ready';
CREATE INDEX idx_media_pending ON media(created_at) WHERE status = 'pending';
CREATE INDEX idx_media_queue   ON media(created_at) WHERE processing_status = 'queued';

CREATE TABLE media_tags (
  media_id  UUID NOT NULL REFERENCES media(id)   ON DELETE CASCADE,
  person_id UUID NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
  PRIMARY KEY (media_id, person_id)
);
CREATE INDEX idx_media_tags_person ON media_tags(person_id);
COMMIT;
