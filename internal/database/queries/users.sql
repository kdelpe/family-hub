-- name: GetLoginUser :one
SELECT id, password_hash, password_changed_at, disabled_at FROM users WHERE email = @email;

-- Who a login is in the tree now, held until the commit so an unlink or relink can't land mid-write.
-- name: LockUserLink :one
SELECT person_id FROM users WHERE id = @id FOR SHARE;

-- name: LockUser :one
SELECT email, role, password_changed_at, disabled_at, (password_hash IS NOT NULL)::boolean AS set_up, person_id
FROM users WHERE id = @id FOR UPDATE;

-- name: RecordLogin :one
-- Answers whether this is their first sign-in ever (the joined row is the one before the update).
UPDATE users u
SET last_login_at = now(), password_hash = coalesce(sqlc.narg(new_password_hash), u.password_hash)
FROM users before
WHERE u.id = @id AND before.id = u.id
RETURNING (before.last_login_at IS NULL)::boolean AS first_sign_in;

-- name: GetUser :one
SELECT id, email, role, person_id FROM users WHERE id = @id;

-- name: CreateAdmin :exec
INSERT INTO users (email, role, password_hash, password_changed_at)
VALUES (@email, 'admin', @password_hash::text, now());

-- name: EmailTaken :one
SELECT EXISTS (SELECT 1 FROM users WHERE email = @email);

-- name: CreateInvitedUser :one
INSERT INTO users (email, role, person_id) VALUES (@email, @role, @person_id) RETURNING id;

-- name: LockEnabledUserByEmail :one
SELECT id FROM users WHERE email = @email AND disabled_at IS NULL FOR UPDATE;

-- name: GetUserPassword :one
SELECT email, password_hash, password_changed_at, disabled_at FROM users WHERE id = @id;

-- name: SetPassword :exec
UPDATE users SET password_hash = @password_hash::text, password_changed_at = clock_timestamp() WHERE id = @id;

-- name: ListUsers :many
SELECT u.id, u.email, u.role, u.disabled_at, u.last_login_at, u.created_at,
  (u.password_hash IS NOT NULL)::boolean AS set_up, u.person_id, coalesce(p.first_name, '')::text AS person_first_name, p.last_name AS person_last_name, p.nickname AS person_nickname,
  -- sqlc can't type a nullable max(), so has_invite says whether invite_expires_at is real.
  (count(t.id) > 0)::boolean AS has_invite, coalesce(max(t.expires_at), u.created_at)::timestamptz AS invite_expires_at
FROM users u
LEFT JOIN auth_tokens t ON t.user_id = u.id AND t.purpose = 'invite' AND t.consumed_at IS NULL
LEFT JOIN persons p ON p.id = u.person_id
WHERE @after_email::text = '' OR (u.email, u.id) > (@after_email::text, @after_id::uuid)
GROUP BY u.id, p.id
ORDER BY u.email, u.id
LIMIT @page_size;

-- name: GetAccount :one
SELECT u.id, u.email, u.role, u.disabled_at, u.last_login_at, u.created_at,
  (u.password_hash IS NOT NULL)::boolean AS set_up, u.person_id, coalesce(p.first_name, '')::text AS person_first_name, p.last_name AS person_last_name, p.nickname AS person_nickname,
  (count(t.id) > 0)::boolean AS has_invite, coalesce(max(t.expires_at), u.created_at)::timestamptz AS invite_expires_at
FROM users u
LEFT JOIN auth_tokens t ON t.user_id = u.id AND t.purpose = 'invite' AND t.consumed_at IS NULL
LEFT JOIN persons p ON p.id = u.person_id
WHERE u.id = @id
GROUP BY u.id, p.id;

-- Only admins who can sign in: an invited admin who never set up can't manage anyone.
-- name: CountUsableAdmins :one
SELECT count(*) FROM users
WHERE role = 'admin' AND disabled_at IS NULL AND password_hash IS NOT NULL;

-- name: SetRoleAndDisabled :exec
UPDATE users
SET role = @role, disabled_at = CASE WHEN @disabled::boolean THEN coalesce(disabled_at, clock_timestamp()) END
WHERE id = @id;

-- The old address's password and reminder stop link mustn't carry over to whoever owns the new one (§5).
-- name: ChangeEmail :exec
UPDATE users SET email = @email, password_hash = NULL, password_changed_at = NULL, email_stop_token = gen_random_uuid()
WHERE id = @id;

-- name: SetUserPerson :exec
UPDATE users SET person_id = sqlc.narg(person_id) WHERE id = @id;

-- Locked, so a login being enabled meanwhile is seen as enabled, not unlinked behind the admin's back.
-- name: LockPersonLogin :one
SELECT id, (disabled_at IS NULL)::boolean AS enabled FROM users WHERE person_id = @person_id FOR UPDATE;

-- name: GetUserPersonID :one
SELECT person_id FROM users WHERE id = @id;

-- Someone an invite can be from: in the tree, with a login that is set up and enabled (§5). The login is
-- held until the commit, so a disable or email change can't land between this check and the send.
-- name: GetInviteSender :one
SELECT p.first_name, p.last_name
FROM persons p JOIN users u ON u.person_id = p.id
WHERE p.id = @id AND p.deleted_at IS NULL AND u.disabled_at IS NULL AND u.password_hash IS NOT NULL
FOR SHARE OF u;

-- name: GetUserFirstName :one
SELECT p.first_name FROM users u JOIN persons p ON p.id = u.person_id AND p.deleted_at IS NULL WHERE u.id = @id;

-- Keeps the password, unlike ChangeEmail: the person proved it and confirmed the new address (§5).
-- name: ChangeOwnEmail :exec
UPDATE users SET email = @email, email_stop_token = gen_random_uuid() WHERE id = @id;

-- Closing an account (§5): its sessions, links, contact requests and reminder records go with it; what it made stays,
-- without its maker. The person it was linked to stays in the tree.
-- name: DeleteUser :exec
DELETE FROM users WHERE id = @id;

-- Who's told of a closed account: admins who can sign in, other than the one closing it.
-- name: UsableAdminEmailsExcept :many
SELECT email FROM users
WHERE role = 'admin' AND disabled_at IS NULL AND password_hash IS NOT NULL AND id <> @id
ORDER BY email;

-- name: LinkedPersonName :one
SELECT p.first_name, p.last_name, p.nickname
FROM users u JOIN persons p ON p.id = u.person_id
WHERE u.id = @id;
