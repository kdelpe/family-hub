-- Counts the story's own edits, so one made against an older copy can be refused. Featuring another story, which
-- unfeatures this one, doesn't count, unlike updated_at. A short lock timeout, so story requests don't queue (§6.2).
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE stories ADD COLUMN revision integer NOT NULL DEFAULT 1;
COMMIT;
