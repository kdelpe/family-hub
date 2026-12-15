-- A name part saved all in lowercase gets a capital at the start of each word, as the server now does on save
-- (internal/names). One with any capital is left as typed. initcap follows the database's en_US.utf8 locale.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE FUNCTION pg_temp.cap(name TEXT) RETURNS TEXT LANGUAGE sql IMMUTABLE
  RETURN CASE WHEN name = lower(name) THEN initcap(name) ELSE name END;

UPDATE persons SET
  first_name  = pg_temp.cap(first_name),
  middle_name = pg_temp.cap(middle_name),
  last_name   = pg_temp.cap(last_name),
  maiden_name = pg_temp.cap(maiden_name),
  nickname    = pg_temp.cap(nickname)
WHERE first_name = lower(first_name) OR middle_name = lower(middle_name) OR last_name = lower(last_name)
  OR maiden_name = lower(maiden_name) OR nickname = lower(nickname);

-- full_name is the parts joined (first, middle, maiden, last), so it's rebuilt from them; an older request with
-- only full_name has it capitalized the same way.
UPDATE access_requests SET
  first_name  = pg_temp.cap(first_name),
  middle_name = pg_temp.cap(middle_name),
  maiden_name = pg_temp.cap(maiden_name),
  last_name   = pg_temp.cap(last_name),
  nickname    = pg_temp.cap(nickname),
  full_name   = CASE
    WHEN first_name IS NULL THEN pg_temp.cap(full_name)
    ELSE concat_ws(' ', pg_temp.cap(first_name), pg_temp.cap(middle_name),
      CASE WHEN lower(maiden_name) IN (lower(middle_name), lower(last_name)) THEN NULL ELSE pg_temp.cap(maiden_name) END,
      pg_temp.cap(last_name))
  END
WHERE full_name = lower(full_name) OR first_name = lower(first_name) OR middle_name = lower(middle_name)
  OR maiden_name = lower(maiden_name) OR last_name = lower(last_name) OR nickname = lower(nickname);

COMMIT;
