-- What the family calls someone, shown with their name everywhere and found by search (§3.1).
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE persons ADD COLUMN nickname TEXT CHECK (nickname IS NULL OR btrim(nickname) <> '');
CREATE INDEX idx_persons_nickname_trgm ON persons USING gin (nickname gin_trgm_ops) WHERE deleted_at IS NULL;
COMMIT;
