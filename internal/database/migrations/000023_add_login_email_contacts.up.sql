-- Everyone who has signed up gets their login's address as a hidden email contact, as new sign-ups now do
-- (owner, 2026-12-19), unless they already list it.
BEGIN;
SET LOCAL lock_timeout = '5s';
INSERT INTO contact_methods (person_id, kind, value)
SELECT u.person_id, 'email', u.email FROM users u
JOIN persons p ON p.id = u.person_id AND p.deleted_at IS NULL
WHERE u.password_hash IS NOT NULL AND NOT EXISTS (SELECT 1 FROM contact_methods c
  WHERE c.person_id = u.person_id AND c.kind = 'email' AND lower(c.value) = lower(u.email));
COMMIT;
