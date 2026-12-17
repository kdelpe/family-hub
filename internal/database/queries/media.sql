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
SELECT id FROM media WHERE id = @id AND uploader_id = @uploader_id AND status = 'pending' AND deleted_at IS NULL FOR UPDATE;

-- name: ConfirmMedia :exec
UPDATE media SET status = 'ready', confirmed_at = now(), caption = sqlc.narg(caption), width = sqlc.narg(width),
  height = sqlc.narg(height)
WHERE id = @id;

-- name: AddMediaTags :exec
INSERT INTO media_tags (media_id, person_id) SELECT @media_id, unnest(@person_ids::uuid[]);

-- Only what's ready and not deleted shows anywhere.
-- name: GetMedia :one
SELECT id, event_id, kind, storage_key, mime_type, size_bytes, caption, variants, width, height, created_at
FROM media WHERE id = @id AND status = 'ready' AND deleted_at IS NULL;

-- Names only, never dates or contacts (§10); people deleted from the tree drop out.
-- name: ListMediaTags :many
SELECT p.id, p.first_name, p.last_name, p.nickname
FROM media_tags mt
JOIN persons p ON p.id = mt.person_id AND p.deleted_at IS NULL
WHERE mt.media_id = @media_id
ORDER BY lower(p.search_name), p.id;
