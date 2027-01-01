-- name: CreateMedia :exec
INSERT INTO media (id, event_id, uploader_id, kind, storage_key, original_filename, mime_type, size_bytes,
  display_size_bytes, variants)
VALUES (@id, sqlc.narg(event_id), @uploader_id, @kind, @storage_key, sqlc.narg(original_filename), @mime_type, @size_bytes,
  sqlc.narg(display_size_bytes), @variants);

-- name: EventExists :one
SELECT EXISTS (SELECT 1 FROM events WHERE id = @id AND deleted_at IS NULL);

-- name: GetPendingMedia :one
SELECT id, uploader_id, storage_key, size_bytes, display_size_bytes, variants
FROM media WHERE id = @id AND status = 'pending' AND deleted_at IS NULL;

-- Held while the upload is marked ready, so two confirms of the same upload can't both run.
-- name: LockPendingMedia :one
SELECT id, event_id, size_bytes, display_size_bytes FROM media
WHERE id = @id AND uploader_id = @uploader_id AND status = 'pending' AND deleted_at IS NULL FOR UPDATE;

-- Held until commit, so the event can't be soft-deleted (an UPDATE) while a photo joins it.
-- name: LockEventForMedia :one
SELECT id FROM events WHERE id = @id AND deleted_at IS NULL FOR SHARE;

-- name: ConfirmMedia :exec
UPDATE media SET status = 'ready', confirmed_at = now(), caption = sqlc.narg(caption), width = sqlc.narg(width),
  height = sqlc.narg(height)
WHERE id = @id;

-- A tag already there is kept: a deleted person's survives an edit (ClearMediaTags), and they may be restored
-- before the edit adds them again.
-- name: AddMediaTags :exec
INSERT INTO media_tags (media_id, person_id) SELECT @media_id, unnest(@person_ids::uuid[])
ON CONFLICT (media_id, person_id) DO NOTHING;

-- Only what's ready and not deleted shows anywhere, and a deleted event's photos go with it.
-- name: GetMedia :one
SELECT m.id, m.event_id, m.kind, m.storage_key, m.mime_type, m.size_bytes, m.caption, m.variants, m.width, m.height,
  m.created_at
FROM media m
LEFT JOIN events e ON e.id = m.event_id
WHERE m.id = @id AND m.status = 'ready' AND m.deleted_at IS NULL AND (m.event_id IS NULL OR e.deleted_at IS NULL)
  -- A deleted person's picture goes with them, and comes back if they're restored.
  AND NOT EXISTS (SELECT 1 FROM persons p WHERE p.avatar_media_id = m.id AND p.deleted_at IS NOT NULL);

-- Names only, never dates or contacts (§10); people deleted from the tree drop out.
-- name: ListMediaTags :many
SELECT p.id, p.first_name, p.last_name, p.nickname
FROM media_tags mt
JOIN persons p ON p.id = mt.person_id AND p.deleted_at IS NULL
WHERE mt.media_id = @media_id
ORDER BY lower(p.search_name), p.id;

-- The person whose picture changes, locked so two changes at once can't both soft-delete the same old one.
-- name: LockPersonAvatar :one
SELECT avatar_media_id FROM persons WHERE id = @id AND deleted_at IS NULL FOR NO KEY UPDATE;

-- name: SetPersonAvatar :exec
UPDATE persons SET avatar_media_id = sqlc.narg(media_id), updated_at = now() WHERE id = @id;

-- A replaced or removed picture; its bucket objects go at the next cleanup (§9.3).
-- name: SoftDeleteMedia :exec
UPDATE media SET deleted_at = now() WHERE id = @id AND deleted_at IS NULL;

-- name: PersonExists :one
SELECT EXISTS (SELECT 1 FROM persons WHERE id = @id AND deleted_at IS NULL);

-- Uploads never confirmed (§9.3). Confirm locks the row first, so one confirmed meanwhile stays ready.
-- name: MarkAbandonedUploads :execrows
UPDATE media SET status = 'failed' WHERE status = 'pending' AND created_at < @before;

-- Failed uploads and deleted photos, kept no longer (owner, 2026-12-18), once their upload link has expired: a
-- replayed upload would otherwise put an object back that no row tracks. In random order, so rows whose objects
-- keep refusing to go can't hold the rest back run after run.
-- name: MediaToPurge :many
SELECT id, storage_key, variants FROM media
WHERE (status = 'failed' OR deleted_at IS NOT NULL) AND created_at < @uploaded_before
ORDER BY random()
LIMIT @max_rows;

-- Only once its bucket objects are gone; the same test again, in case it changed since it was listed.
-- name: PurgeMedia :exec
DELETE FROM media WHERE id = @id AND (status = 'failed' OR deleted_at IS NOT NULL) AND created_at < @uploaded_before;

-- An event's album, in the order photos were added: the first is its cover (design notes §4.5a). A story's
-- recording stays out, since it's private until the story is published (§9.6).
-- name: ListEventMedia :many
SELECT id, event_id, kind, storage_key, mime_type, size_bytes, caption, variants, width, height, created_at
FROM media
WHERE event_id = @event_id AND status = 'ready' AND deleted_at IS NULL AND NOT for_story
ORDER BY created_at, id;

-- Each event's cover (its album's first, oldest first) and how many photos and videos it has, so Events is one read.
-- name: ListEventCovers :many
SELECT DISTINCT ON (m.event_id) e.id AS event_id, m.kind, m.storage_key, m.variants,
  count(*) FILTER (WHERE m.kind = 'photo') OVER (PARTITION BY m.event_id) AS photo_count,
  count(*) FILTER (WHERE m.kind = 'video') OVER (PARTITION BY m.event_id) AS video_count
FROM media m
JOIN events e ON e.id = m.event_id AND e.deleted_at IS NULL
WHERE m.status = 'ready' AND m.deleted_at IS NULL AND NOT m.for_story
ORDER BY m.event_id, m.created_at, m.id;

-- Everyone tagged in each event's album, once per event, for the Events page's "In these photos".
-- name: ListEventCoverTags :many
SELECT DISTINCT m.event_id::uuid AS event_id, p.id, p.first_name, p.last_name, p.nickname, lower(p.search_name) AS sort_name
FROM media_tags mt
JOIN media m ON m.id = mt.media_id
JOIN events e ON e.id = m.event_id AND e.deleted_at IS NULL
JOIN persons p ON p.id = mt.person_id AND p.deleted_at IS NULL
WHERE m.status = 'ready' AND m.deleted_at IS NULL AND NOT m.for_story
ORDER BY 1, sort_name, p.id;

-- Everyone tagged across an event's album at once, so the album is one read.
-- name: ListEventMediaTags :many
SELECT mt.media_id, p.id, p.first_name, p.last_name, p.nickname
FROM media_tags mt
JOIN media m ON m.id = mt.media_id
JOIN persons p ON p.id = mt.person_id AND p.deleted_at IS NULL
WHERE m.event_id = @event_id AND m.status = 'ready' AND m.deleted_at IS NULL AND NOT m.for_story
ORDER BY lower(p.search_name), p.id;

-- Only an event's photo, never a profile picture: those change through the avatar routes, which keep
-- persons.avatar_media_id in step. The event is held too, so it can't be deleted meanwhile.
-- name: LockEventMedia :one
SELECT m.id FROM media m
JOIN events e ON e.id = m.event_id AND e.deleted_at IS NULL
WHERE m.id = @id AND m.status = 'ready' AND m.deleted_at IS NULL AND NOT m.for_story
FOR NO KEY UPDATE OF m FOR SHARE OF e;

-- name: SetMediaCaption :exec
UPDATE media SET caption = sqlc.narg(caption) WHERE id = @id;

-- Deleted people's tags stay: nobody can see them to send them back, and they return if the person is restored.
-- name: ClearMediaTags :exec
DELETE FROM media_tags mt USING persons p
WHERE mt.media_id = @media_id AND p.id = mt.person_id AND p.deleted_at IS NULL;
