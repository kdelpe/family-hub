-- name: GetUsableToken :one
SELECT t.id, t.user_id, t.purpose, t.new_email, u.email
FROM auth_tokens t JOIN users u ON u.id = t.user_id
WHERE t.token_hash = @token_hash AND t.consumed_at IS NULL AND t.expires_at > now() AND u.disabled_at IS NULL;

-- name: GetTokenNames :one
SELECT invitee.first_name AS invitee_first_name, sender.first_name AS from_first_name, sender.last_name AS from_last_name
FROM auth_tokens t JOIN users u ON u.id = t.user_id
LEFT JOIN persons invitee ON invitee.id = u.person_id AND invitee.deleted_at IS NULL
LEFT JOIN persons sender ON sender.id = t.from_person_id AND sender.deleted_at IS NULL
WHERE t.id = @id;

-- Deletes all the user's tokens and reports whether the presented one was still usable;
-- the caller rolls back if not. clock_timestamp, as now() is when the transaction began, before its wait for the lock.
-- name: UseToken :one
WITH deleted AS (DELETE FROM auth_tokens WHERE user_id = @user_id RETURNING id, consumed_at, expires_at)
SELECT EXISTS (SELECT 1 FROM deleted WHERE id = @id AND consumed_at IS NULL AND expires_at > clock_timestamp());

-- name: CreateToken :exec
INSERT INTO auth_tokens (user_id, purpose, token_hash, expires_at, from_person_id, sent_by_user_id)
VALUES (@user_id, @purpose, @token_hash, now() + @lifetime::interval, sqlc.narg(from_person_id), sqlc.narg(sent_by_user_id));

-- name: DeleteUserTokens :exec
DELETE FROM auth_tokens WHERE user_id = @user_id;

-- name: DeleteOldExpiredTokens :execrows
WITH doomed AS (
	SELECT id FROM auth_tokens WHERE expires_at < clock_timestamp() - interval '7 days'
	ORDER BY expires_at LIMIT @batch_size FOR UPDATE SKIP LOCKED
)
DELETE FROM auth_tokens t USING doomed WHERE t.id = doomed.id;

-- Under the user lock, in the request's own transaction: the newest request is the latest choice.
-- name: DeleteOtherEmailChanges :exec
DELETE FROM auth_tokens WHERE user_id = @user_id AND purpose = 'email_change' AND token_hash <> @keep_hash;

-- name: CreateEmailChangeToken :exec
INSERT INTO auth_tokens (user_id, purpose, token_hash, expires_at, new_email)
VALUES (@user_id, 'email_change', @token_hash, now() + @lifetime::interval, @new_email);

-- Counted before the password is checked, so parallel guesses can't outrun the cap.
-- name: CountWrongPasswordTry :one
UPDATE auth_tokens SET wrong_passwords = wrong_passwords + 1 WHERE id = @id RETURNING wrong_passwords;

-- name: UncountPasswordTry :exec
UPDATE auth_tokens SET wrong_passwords = wrong_passwords - 1 WHERE id = @id AND wrong_passwords > 0;

-- name: DeleteToken :exec
DELETE FROM auth_tokens WHERE id = @id;
