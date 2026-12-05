-- Counts the story's own edits, so one made against an older copy can be refused. Featuring another story, which
-- unfeatures this one, doesn't count, unlike updated_at.
ALTER TABLE stories ADD COLUMN revision integer NOT NULL DEFAULT 1;
