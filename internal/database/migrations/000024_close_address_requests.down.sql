-- Only the check goes: which asks were waiting, and which addresses were shared, isn't kept to restore.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE contact_methods DROP CONSTRAINT contact_methods_address_hidden;
COMMIT;
