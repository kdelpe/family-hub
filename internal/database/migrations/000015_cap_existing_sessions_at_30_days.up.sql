-- Sessions now last at most 30 days (§5); those made under the old 180-day cap get the new one.
BEGIN;
SET LOCAL lock_timeout = '5s';
UPDATE sessions SET expires_at = created_at + interval '30 days' WHERE expires_at > created_at + interval '30 days';
COMMIT;
