-- An optional reason the asker gives, shown only to the person asked (owner, 2026-12-21).
-- A short lock timeout, as adding the check locks contact_requests (§6.2).
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE contact_requests ADD COLUMN note TEXT CONSTRAINT contact_requests_note_length CHECK (char_length(note) <= 150);
COMMIT;
