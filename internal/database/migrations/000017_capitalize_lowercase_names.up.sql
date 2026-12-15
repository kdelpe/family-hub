-- A name part saved all in lowercase gets a capital at the start of each word, as the server now does on save
-- (internal/names). One with any capital is left as typed.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- initcap follows the database's locale; under C or POSIX it would split "émile" at the é. Stop rather than misspell.
DO $$
BEGIN
  IF initcap('émile') <> 'Émile' THEN
    RAISE EXCEPTION 'the database locale doesn''t capitalize accented letters; run this migration on a UTF-8 locale';
  END IF;
END $$;

CREATE FUNCTION pg_temp.cap(name TEXT) RETURNS TEXT LANGUAGE sql IMMUTABLE
  RETURN CASE WHEN name = lower(name) THEN initcap(normalize(name, NFC)) ELSE name END;
-- As foldName in internal/admin/access.go, short of dropping accents.
CREATE FUNCTION pg_temp.fold(name TEXT) RETURNS TEXT LANGUAGE sql IMMUTABLE
  RETURN btrim(regexp_replace(lower(name), '[^[:alnum:]]+', ' ', 'g'));

UPDATE persons SET
  first_name  = pg_temp.cap(first_name),
  middle_name = pg_temp.cap(middle_name),
  last_name   = pg_temp.cap(last_name),
  maiden_name = pg_temp.cap(maiden_name),
  nickname    = pg_temp.cap(nickname),
  updated_at  = now()
WHERE first_name = lower(first_name) OR middle_name = lower(middle_name) OR last_name = lower(last_name)
  OR maiden_name = lower(maiden_name) OR nickname = lower(nickname);

-- full_name is the parts joined (first, middle, maiden, last), so it's rebuilt from them; an older request with
-- only full_name has it capitalized the same way.
UPDATE access_requests SET
  first_name    = pg_temp.cap(first_name),
  middle_name   = pg_temp.cap(middle_name),
  maiden_name   = pg_temp.cap(maiden_name),
  last_name     = pg_temp.cap(last_name),
  nickname      = pg_temp.cap(nickname),
  related_names = ARRAY(SELECT pg_temp.cap(n) FROM unnest(related_names) WITH ORDINALITY AS r(n, i) ORDER BY i),
  full_name     = CASE
    WHEN first_name IS NULL THEN pg_temp.cap(full_name)
    ELSE concat_ws(' ', pg_temp.cap(first_name), pg_temp.cap(middle_name),
      CASE WHEN pg_temp.fold(maiden_name) IN (pg_temp.fold(middle_name), pg_temp.fold(last_name)) THEN NULL
        ELSE pg_temp.cap(maiden_name) END,
      pg_temp.cap(last_name))
  END
WHERE full_name = lower(full_name) OR first_name = lower(first_name) OR middle_name = lower(middle_name)
  OR maiden_name = lower(maiden_name) OR last_name = lower(last_name) OR nickname = lower(nickname)
  OR EXISTS (SELECT 1 FROM unnest(related_names) n WHERE n = lower(n));

DROP FUNCTION pg_temp.cap(TEXT);
DROP FUNCTION pg_temp.fold(TEXT);
COMMIT;
