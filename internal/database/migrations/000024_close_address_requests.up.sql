-- Family no longer ask for an address, only a phone number; with it, the person can share theirs (owner, 2026-12-21).
-- Waiting asks go, shares are taken back (kept as answered, like any revoke), and every address becomes only its
-- owner's, which the check then holds. A short lock timeout, as the check locks contact_methods (§6.2).
BEGIN;
SET LOCAL lock_timeout = '5s';
DELETE FROM contact_requests WHERE kind = 'address' AND status = 'pending';
UPDATE contact_requests SET status = 'revoked', decided_at = now() WHERE kind = 'address' AND status = 'shared';
UPDATE contact_methods SET visibility = 'hidden', updated_at = now() WHERE kind = 'address' AND visibility <> 'hidden';
ALTER TABLE contact_methods ADD CONSTRAINT contact_methods_address_hidden CHECK (kind <> 'address' OR visibility = 'hidden');
COMMIT;
