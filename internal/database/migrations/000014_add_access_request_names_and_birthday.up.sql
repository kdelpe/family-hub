-- The form asks for each name and the birthday separately (§5). Older requests keep only full_name, which new
-- ones still fill in, joined from the names.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE access_requests
  ADD COLUMN first_name  TEXT CHECK (first_name IS NULL OR btrim(first_name) <> ''),
  ADD COLUMN middle_name TEXT CHECK (middle_name IS NULL OR btrim(middle_name) <> ''),
  ADD COLUMN last_name   TEXT CHECK (last_name IS NULL OR btrim(last_name) <> ''),
  ADD COLUMN nickname    TEXT CHECK (nickname IS NULL OR btrim(nickname) <> ''),
  ADD COLUMN birth_date  DATE;
COMMIT;
