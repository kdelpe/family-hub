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

UPDATE persons SET
  first_name  = pg_temp.cap(first_name),
  middle_name = pg_temp.cap(middle_name),
  last_name   = pg_temp.cap(last_name),
  maiden_name = pg_temp.cap(maiden_name),
  nickname    = pg_temp.cap(nickname),
  updated_at  = now()
WHERE pg_temp.cap(first_name) <> first_name OR pg_temp.cap(middle_name) <> middle_name
  OR pg_temp.cap(last_name) <> last_name OR pg_temp.cap(maiden_name) <> maiden_name OR pg_temp.cap(nickname) <> nickname;

-- full_name was joined from the parts, so it's rebuilt when one of them changes, keeping the maiden name only if it
-- was in there (the app leaves one out that repeats the middle or last name). One with only full_name is capitalized.
UPDATE access_requests SET
  first_name    = pg_temp.cap(first_name),
  middle_name   = pg_temp.cap(middle_name),
  maiden_name   = pg_temp.cap(maiden_name),
  last_name     = pg_temp.cap(last_name),
  nickname      = pg_temp.cap(nickname),
  related_names = ARRAY(SELECT pg_temp.cap(n) FROM unnest(related_names) WITH ORDINALITY AS r(n, i) ORDER BY i),
  full_name     = CASE
    WHEN first_name IS NULL THEN pg_temp.cap(full_name)
    WHEN pg_temp.cap(first_name) <> first_name OR pg_temp.cap(middle_name) <> middle_name
      OR pg_temp.cap(maiden_name) <> maiden_name OR pg_temp.cap(last_name) <> last_name
      THEN concat_ws(' ', pg_temp.cap(first_name), pg_temp.cap(middle_name),
        CASE WHEN full_name = concat_ws(' ', first_name, middle_name, maiden_name, last_name) THEN pg_temp.cap(maiden_name) END,
        pg_temp.cap(last_name))
    ELSE full_name
  END
WHERE pg_temp.cap(full_name) <> full_name OR pg_temp.cap(first_name) <> first_name
  OR pg_temp.cap(middle_name) <> middle_name OR pg_temp.cap(maiden_name) <> maiden_name
  OR pg_temp.cap(last_name) <> last_name OR pg_temp.cap(nickname) <> nickname
  OR EXISTS (SELECT 1 FROM unnest(related_names) n WHERE pg_temp.cap(n) <> n);

DROP FUNCTION pg_temp.cap(TEXT);
COMMIT;
