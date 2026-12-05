BEGIN;
SET LOCAL lock_timeout = '5s';
DROP INDEX idx_persons_nickname_trgm;
ALTER TABLE persons DROP COLUMN nickname;
COMMIT;
