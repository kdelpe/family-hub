-- Only the first caller for a login and day gets the row, so a restart or a second server never mails it twice.
-- It re-checks the login as it stands, so one disabled, turned off, readdressed, demoted or moved to another time
-- zone since the list was read isn't mailed (a new zone waits for its own 8 am).
-- name: ClaimReminder :execrows
INSERT INTO reminder_sends (day, user_id)
SELECT @day, u.id FROM users u
WHERE u.id = @user_id AND u.email = @email AND u.role = @role AND u.time_zone IS NOT DISTINCT FROM sqlc.narg(time_zone)::text
  AND u.disabled_at IS NULL AND u.password_hash IS NOT NULL AND u.reminder_emails
ON CONFLICT DO NOTHING;

-- A failed send gives the claim back, so the next try mails it.
-- name: ReleaseReminder :exec
DELETE FROM reminder_sends WHERE day = @day AND user_id = @user_id;

-- name: DeleteOldReminderSends :exec
DELETE FROM reminder_sends WHERE day < @before;

-- Logins that finished their invite, aren't disabled and still want the email, with their time zone and the
-- last day they were mailed, since "today" is each one's own (architecture §5.3).
-- name: ReminderRecipients :many
SELECT u.id, u.email, u.role, u.email_stop_token, u.person_id, u.time_zone, p.first_name, p.nickname,
  COALESCE((SELECT max(s.day) FROM reminder_sends s WHERE s.user_id = u.id), '0001-01-01')::date AS last_sent
FROM users u
LEFT JOIN persons p ON p.id = u.person_id AND p.deleted_at IS NULL
WHERE u.disabled_at IS NULL AND u.password_hash IS NOT NULL AND u.reminder_emails
ORDER BY u.id;

-- name: EventsOn :many
SELECT title, location
FROM events
WHERE deleted_at IS NULL AND event_date_precision = 'day' AND event_date = @day::date
ORDER BY title, id;

-- The first few, oldest first, and how many are waiting in all.
-- name: PendingAccessRequests :many
SELECT full_name, relationship, related_names, created_at, count(*) OVER () AS waiting
FROM access_requests
WHERE status = 'pending'
ORDER BY created_at, id
LIMIT @max_listed;

-- name: ReminderSetting :one
SELECT email, reminder_emails FROM users WHERE id = @id AND disabled_at IS NULL;

-- name: SetReminderEmails :one
UPDATE users SET reminder_emails = @reminder_emails WHERE id = @id AND disabled_at IS NULL
RETURNING email, reminder_emails;

-- name: StopReminderEmails :execrows
UPDATE users SET reminder_emails = false WHERE email_stop_token = @email_stop_token AND disabled_at IS NULL;

-- Written only when it changed; the count is of active logins with that id, so a disabled one reads as gone.
-- name: SetTimeZone :one
WITH login AS (SELECT u.id FROM users u WHERE u.id = @user_id AND u.disabled_at IS NULL),
changed AS (
  UPDATE users SET time_zone = @time_zone FROM login
  WHERE users.id = login.id AND users.time_zone IS DISTINCT FROM @time_zone
  RETURNING users.id
)
SELECT count(*) FROM login;
