package auth

import (
	"context"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	mailmocks "github.com/kdelpe/family-hub/internal/mail/mocks"
)

const newPassword = "purple staple orbit"

func TestSetPasswordWithToken(t *testing.T) {
	tests := []struct {
		name     string
		purpose  string
		setup    string
		token    func(issued string) string
		password string
		wantErr  error
		// A refused password mustn't burn the link.
		linkStillWorks bool
	}{
		{name: "invite for a user without a password", purpose: purposeInvite, setup: `UPDATE users SET password_hash = NULL, password_changed_at = NULL`},
		{name: "password reset", purpose: purposePasswordReset},
		{name: "malformed token", purpose: purposePasswordReset, token: func(string) string { return "not-a-token" }, wantErr: ErrInvalidToken},
		{name: "unknown token", purpose: purposePasswordReset, token: func(string) string { return "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" }, wantErr: ErrInvalidToken},
		{name: "expired", purpose: purposePasswordReset, setup: `UPDATE auth_tokens SET expires_at = now() - interval '1 second'`, wantErr: ErrInvalidToken},
		{name: "disabled user", purpose: purposeInvite, setup: `UPDATE users SET disabled_at = now()`, wantErr: ErrInvalidToken},
		{name: "password too short", purpose: purposePasswordReset, password: "short", wantErr: ErrPasswordTooShort, linkStillWorks: true},
		{name: "password is the email", purpose: purposePasswordReset, password: testEmail, wantErr: ErrPasswordTooCommon, linkStillWorks: true},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			svc, pool, userID := withTestUser(t)
			token, err := insertToken(t, pool, userID, tt.purpose)
			require.NoError(t, err)
			if tt.setup != "" {
				_, err := pool.Exec(t.Context(), tt.setup)
				require.NoError(t, err)
			}
			if tt.token != nil {
				token = tt.token(token)
			}
			password := newPassword
			if tt.password != "" {
				password = tt.password
			}
			before := passwordState(t, pool)

			user, err := svc.SetPasswordWithToken(t.Context(), SetPasswordInput{Token: token, Password: password})

			if tt.wantErr != nil {
				require.ErrorIs(t, err, tt.wantErr)
				assert.Equal(t, before, passwordState(t, pool))
				assert.Equal(t, 0, count(t, pool, `SELECT count(*) FROM sessions`))
				if tt.linkStillWorks {
					_, err = svc.SetPasswordWithToken(t.Context(), SetPasswordInput{Token: token, Password: newPassword})
					assert.NoError(t, err)
				}
				return
			}
			require.NoError(t, err)
			assert.Equal(t, User{ID: userID, Email: testEmail, Role: "member"}, user)
			assert.Zero(t, count(t, pool, `SELECT count(*) FROM sessions`), "no session: they sign in next")
			assert.Zero(t, count(t, pool, `SELECT count(*) FROM users WHERE last_login_at IS NOT NULL`), "setting a password isn't signing in")
			_, _, err = svc.Login(t.Context(), LoginInput{Email: testEmail, Password: newPassword})
			assert.NoError(t, err)
		})
	}
}

func TestSetPasswordWithTokenWorksOnce(t *testing.T) {
	svc, pool, userID := withTestUser(t)
	token, err := insertToken(t, pool, userID, purposePasswordReset)
	require.NoError(t, err)
	_, err = svc.SetPasswordWithToken(t.Context(), SetPasswordInput{Token: token, Password: newPassword})
	require.NoError(t, err)

	_, err = svc.SetPasswordWithToken(t.Context(), SetPasswordInput{Token: token, Password: "another fine password"})

	assert.ErrorIs(t, err, ErrInvalidToken)
	_, _, err = svc.Login(t.Context(), LoginInput{Email: testEmail, Password: newPassword})
	assert.NoError(t, err)
}

func TestSetPasswordWithTokenRevokesOtherCredentials(t *testing.T) {
	svc, pool, userID := withTestUser(t)
	oldSession, _, err := svc.Login(t.Context(), LoginInput{Email: testEmail, Password: testPassword})
	require.NoError(t, err)
	otherReset, err := insertToken(t, pool, userID, purposePasswordReset)
	require.NoError(t, err)
	invite, err := insertToken(t, pool, userID, purposeInvite)
	require.NoError(t, err)
	token, err := insertToken(t, pool, userID, purposePasswordReset)
	require.NoError(t, err)

	_, err = svc.SetPasswordWithToken(t.Context(), SetPasswordInput{Token: token, Password: newPassword})
	require.NoError(t, err)

	_, err = NewSessions(pool).Authenticate(t.Context(), oldSession)
	assert.ErrorIs(t, err, ErrNoSession)
	for _, other := range []string{otherReset, invite} {
		_, err = svc.SetPasswordWithToken(t.Context(), SetPasswordInput{Token: other, Password: "another fine password"})
		assert.ErrorIs(t, err, ErrInvalidToken)
	}
	_, _, err = svc.Login(t.Context(), LoginInput{Email: testEmail, Password: testPassword})
	assert.ErrorIs(t, err, ErrInvalidCredentials)
}

func TestSetPasswordWithTokenEndsTheSessionItReplaces(t *testing.T) {
	svc, pool, userID := withTestUser(t)
	var otherID uuid.UUID
	require.NoError(t, pool.QueryRow(t.Context(), `INSERT INTO users (email) VALUES ('other@example.com') RETURNING id`).Scan(&otherID))
	othersSession, err := NewSessions(pool).Create(t.Context(), otherID, "")
	require.NoError(t, err)
	token, err := insertToken(t, pool, userID, purposeInvite)
	require.NoError(t, err)

	_, err = svc.SetPasswordWithToken(t.Context(), SetPasswordInput{Token: token, Password: newPassword, ReplacesToken: othersSession})

	require.NoError(t, err)
	_, err = NewSessions(pool).Authenticate(t.Context(), othersSession)
	assert.ErrorIs(t, err, ErrNoSession)
}

func TestSetPasswordWithTokenIsAllOrNothing(t *testing.T) {
	svc, pool, userID := withTestUser(t)
	_, err := insertToken(t, pool, userID, purposeInvite)
	require.NoError(t, err)
	token, err := insertToken(t, pool, userID, purposePasswordReset)
	require.NoError(t, err)
	_, _, err = svc.Login(t.Context(), LoginInput{Email: testEmail, Password: testPassword})
	require.NoError(t, err)
	// Signing the sessions out comes last, so every earlier write has to roll back.
	_, err = pool.Exec(t.Context(), `
		CREATE FUNCTION refuse() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'refused'; END $$;
		CREATE TRIGGER refuse_sessions BEFORE DELETE ON sessions FOR EACH ROW EXECUTE FUNCTION refuse();`)
	require.NoError(t, err)
	before := passwordState(t, pool)

	_, err = svc.SetPasswordWithToken(t.Context(), SetPasswordInput{Token: token, Password: newPassword})

	require.Error(t, err)
	assert.Equal(t, before, passwordState(t, pool))
	assert.Equal(t, 1, count(t, pool, `SELECT count(*) FROM sessions`))
	assert.Equal(t, 2, count(t, pool, `SELECT count(*) FROM auth_tokens`))
	_, err = pool.Exec(t.Context(), `DROP TRIGGER refuse_sessions ON sessions`)
	require.NoError(t, err)
	_, err = svc.SetPasswordWithToken(t.Context(), SetPasswordInput{Token: token, Password: newPassword})
	assert.NoError(t, err, "the link is still usable")
}

func TestSetPasswordWithTokenConcurrently(t *testing.T) {
	svc, pool, userID := withTestUser(t)
	token, err := insertToken(t, pool, userID, purposePasswordReset)
	require.NoError(t, err)

	errs := make(chan error, 4)
	for range cap(errs) {
		go func() {
			_, err := svc.SetPasswordWithToken(t.Context(), SetPasswordInput{Token: token, Password: newPassword})
			errs <- err
		}()
	}
	var succeeded int
	for range cap(errs) {
		if err := <-errs; err == nil {
			succeeded++
		} else {
			assert.ErrorIs(t, err, ErrInvalidToken)
		}
	}

	assert.Equal(t, 1, succeeded)
	assert.Zero(t, count(t, pool, `SELECT count(*) FROM sessions`))
}

func TestSetPasswordWithTokenRefusedWhenAChangeWinsTheLock(t *testing.T) {
	tests := []struct {
		name   string
		change string
		wait   time.Duration
	}{
		{name: "token used meanwhile", change: `DELETE FROM auth_tokens`},
		{name: "disabled", change: `UPDATE users SET disabled_at = now()`},
		{name: "email change", change: `UPDATE users SET email = 'test.new@example.com'`},
		{name: "expires during the wait", change: `UPDATE auth_tokens SET expires_at = clock_timestamp() + interval '300 milliseconds'`, wait: 500 * time.Millisecond},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			svc, pool, userID := withTestUser(t)
			token, err := insertToken(t, pool, userID, purposePasswordReset)
			require.NoError(t, err)
			change, err := pool.Begin(t.Context())
			require.NoError(t, err)
			t.Cleanup(func() { _ = change.Rollback(context.Background()) })
			_, err = change.Exec(t.Context(), `SELECT 1 FROM users FOR UPDATE; `+tt.change)
			require.NoError(t, err)
			before := passwordState(t, pool)

			done := make(chan error, 1)
			go func() {
				_, err := svc.SetPasswordWithToken(t.Context(), SetPasswordInput{Token: token, Password: newPassword})
				done <- err
			}()
			require.Eventually(t, func() bool {
				var waiting bool
				err := pool.QueryRow(context.Background(), `SELECT EXISTS (SELECT FROM pg_stat_activity
					WHERE wait_event_type = 'Lock' AND query LIKE '-- name: LockUser %')`).Scan(&waiting)
				return err == nil && waiting
			}, 10*time.Second, 10*time.Millisecond, "waits on the change's row lock")
			time.Sleep(tt.wait)
			require.NoError(t, change.Commit(t.Context()))

			assert.ErrorIs(t, <-done, ErrInvalidToken)
			assert.Equal(t, before, passwordState(t, pool))
			assert.Equal(t, 0, count(t, pool, `SELECT count(*) FROM sessions`))
		})
	}
}

func TestSetPasswordWithTokenIsBusyWhileARowStaysLocked(t *testing.T) {
	tests := []struct {
		name string
		hold string
	}{
		{name: "the user row", hold: `SELECT 1 FROM users FOR UPDATE`},
		{name: "the token row, past the user lock", hold: `SELECT 1 FROM auth_tokens FOR UPDATE`},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			svc, pool, userID := withTestUser(t)
			svc.lockTimeout = 100 * time.Millisecond
			token, err := insertToken(t, pool, userID, purposePasswordReset)
			require.NoError(t, err)
			holder, err := pool.Begin(t.Context())
			require.NoError(t, err)
			t.Cleanup(func() { _ = holder.Rollback(context.Background()) })
			_, err = holder.Exec(t.Context(), tt.hold)
			require.NoError(t, err)

			_, err = svc.SetPasswordWithToken(t.Context(), SetPasswordInput{Token: token, Password: newPassword})

			assert.ErrorIs(t, err, ErrBusy)
			require.NoError(t, holder.Rollback(t.Context()))
			_, err = svc.SetPasswordWithToken(t.Context(), SetPasswordInput{Token: token, Password: newPassword})
			assert.NoError(t, err, "a busy refusal leaves the link usable")
		})
	}
}

// The stored hash and its change time, to show a refusal left the password alone.
func passwordState(t *testing.T, pool *pgxpool.Pool) string {
	t.Helper()
	var state string
	require.NoError(t, pool.QueryRow(t.Context(),
		`SELECT coalesce(password_hash, '') || '|' || coalesce(password_changed_at::text, '') FROM users`).Scan(&state))
	return state
}

func insertToken(t *testing.T, pool *pgxpool.Pool, userID uuid.UUID, purpose string) (string, error) {
	t.Helper()
	raw, token, err := newToken()
	if err != nil {
		return "", err
	}
	_, err = pool.Exec(t.Context(), `INSERT INTO auth_tokens (user_id, purpose, token_hash, expires_at) VALUES ($1, $2, $3, now() + interval '30 minutes')`,
		userID, purpose, hashToken(raw))
	return token, err
}

func TestSigningUpAddsTheLoginEmailAsAContact(t *testing.T) {
	tests := []struct {
		name    string
		purpose string
		linked  bool
		listed  []string
		want    []string
	}{
		{name: "an invite adds it, hidden", purpose: purposeInvite, linked: true, want: []string{"test@example.com|hidden"}},
		{name: "one already listed isn't added again", purpose: purposeInvite, linked: true, listed: []string{"Test@Example.com|family"}, want: []string{"Test@Example.com|family"}},
		{name: "a password reset isn't a sign-up", purpose: purposePasswordReset, linked: true},
		{name: "a login linked to nobody", purpose: purposeInvite},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			svc, pool, userID := withTestUser(t)
			if tt.linked {
				linkTestUser(t, pool, tt.listed...)
			}
			token, err := insertToken(t, pool, userID, tt.purpose)
			require.NoError(t, err)

			_, err = svc.SetPasswordWithToken(t.Context(), SetPasswordInput{Token: token, Password: newPassword})

			require.NoError(t, err)
			assert.Equal(t, tt.want, emailContacts(t, pool))
		})
	}
}

// linkTestUser links the test user to a new person with the given "address|visibility" email contacts.
func linkTestUser(t *testing.T, pool *pgxpool.Pool, contacts ...string) {
	t.Helper()
	_, err := pool.Exec(t.Context(), `WITH p AS (INSERT INTO persons (first_name) VALUES ('Odile') RETURNING id)
		UPDATE users SET person_id = (SELECT id FROM p)`)
	require.NoError(t, err)
	for _, c := range contacts {
		_, err := pool.Exec(t.Context(), `INSERT INTO contact_methods (person_id, kind, value, visibility)
			SELECT person_id, 'email', split_part($1, '|', 1), split_part($1, '|', 2) FROM users`, c)
		require.NoError(t, err)
	}
}

func emailContacts(t *testing.T, pool *pgxpool.Pool) []string {
	t.Helper()
	rows, err := pool.Query(t.Context(), `SELECT value || '|' || visibility FROM contact_methods WHERE kind = 'email' ORDER BY value`)
	require.NoError(t, err)
	got, err := pgx.CollectRows(rows, pgx.RowTo[string])
	require.NoError(t, err)
	if len(got) == 0 {
		return nil
	}
	return got
}

// A contact write holds its person; the automatic ones wait for it rather than write a row it's about to overwrite.
func TestLoginEmailContactWaitsForAContactWrite(t *testing.T) {
	tests := []struct {
		name string
		run  func(t *testing.T, svc *Service, pool *pgxpool.Pool, userID uuid.UUID) func() error
		want []string
	}{
		{
			name: "signing up",
			run: func(t *testing.T, svc *Service, pool *pgxpool.Pool, userID uuid.UUID) func() error {
				token, err := insertToken(t, pool, userID, purposeInvite)
				require.NoError(t, err)
				return func() error {
					_, err := svc.SetPasswordWithToken(t.Context(), SetPasswordInput{Token: token, Password: newPassword})
					return err
				}
			},
			want: []string{"test@example.com|hidden"},
		},
		{
			name: "confirming a new email",
			run: func(t *testing.T, svc *Service, pool *pgxpool.Pool, userID uuid.UUID) func() error {
				_, err := pool.Exec(t.Context(), `INSERT INTO contact_methods (person_id, kind, value) SELECT person_id, 'email', email FROM users`)
				require.NoError(t, err)
				token, _ := requestedChange(t, svc, pool, userID)
				return func() error {
					_, err := NewEmailChanges(svc, mailmocks.NewMailer(t), testBaseURL).Confirm(t.Context(), token, testPassword)
					return err
				}
			},
			want: []string{"new@example.com|hidden"},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			svc, pool, userID := withTestUser(t)
			linkTestUser(t, pool)
			attempt := tt.run(t, svc, pool, userID)
			svc.lockTimeout = 100 * time.Millisecond
			holder, err := pool.Begin(t.Context())
			require.NoError(t, err)
			t.Cleanup(func() { _ = holder.Rollback(context.Background()) })
			_, err = holder.Exec(t.Context(), `SELECT 1 FROM persons FOR NO KEY UPDATE`)
			require.NoError(t, err)

			assert.ErrorIs(t, attempt(), ErrBusy)
			require.NoError(t, holder.Rollback(t.Context()))
			require.NoError(t, attempt(), "a busy refusal leaves the link usable")
			assert.Equal(t, tt.want, emailContacts(t, pool))
		})
	}
}

func TestCreateInvite(t *testing.T) {
	svc, pool, userID := withTestUser(t)

	invite, err := CreateInvite(t.Context(), pool, userID, Sender{SentBy: userID})

	require.NoError(t, err)
	assert.Equal(t, 1, count(t, pool, `SELECT count(*) FROM auth_tokens WHERE purpose = 'invite' AND expires_at BETWEEN now() + interval '7 days' - interval '1 minute' AND now() + interval '7 days'`))
	_, err = svc.SetPasswordWithToken(t.Context(), SetPasswordInput{Token: invite, Password: newPassword})
	assert.NoError(t, err)
}

// withNames links the user to Darline and makes the link from the sender given as (first_name, last_name, deleted_at).
func withNames(sender string) string {
	return `WITH invitee AS (INSERT INTO persons (first_name) VALUES ('Darline') RETURNING id),
		sender AS (INSERT INTO persons (first_name, last_name, deleted_at) VALUES ` + sender + ` RETURNING id),
		linked AS (UPDATE users SET person_id = (SELECT id FROM invitee))
		UPDATE auth_tokens SET from_person_id = (SELECT id FROM sender)`
}

func TestPreviewLink(t *testing.T) {
	tests := []struct {
		name    string
		purpose string
		email   string
		setup   string
		token   func(issued string) string
		want    LinkPreview
		wantErr error
	}{
		{name: "invite", purpose: purposeInvite, want: LinkPreview{Purpose: purposeInvite, Email: testEmail}},
		{name: "password reset", purpose: purposePasswordReset, want: LinkPreview{Purpose: purposePasswordReset, Email: testEmail}},
		{name: "an invite names who it's for and who it's from", purpose: purposeInvite, setup: withNames(`('Nadège', 'Pluviose', NULL)`),
			want: LinkPreview{Purpose: purposeInvite, Email: testEmail, InviteeFirstName: new("Darline"), FromName: new("Nadège Pluviose")}},
		{name: "a sender without a last name", purpose: purposeInvite, setup: withNames(`('Nadège', NULL, NULL)`),
			want: LinkPreview{Purpose: purposeInvite, Email: testEmail, InviteeFirstName: new("Darline"), FromName: new("Nadège")}},
		{name: "a deleted sender is left out", purpose: purposeInvite, setup: withNames(`('Nadège', 'Pluviose', now())`),
			want: LinkPreview{Purpose: purposeInvite, Email: testEmail, InviteeFirstName: new("Darline")}},
		{name: "malformed token", purpose: purposeInvite, token: func(string) string { return "not-a-token" }, wantErr: ErrInvalidToken},
		{name: "unknown token", purpose: purposeInvite, token: func(string) string { return "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" }, wantErr: ErrInvalidToken},
		{name: "expired", purpose: purposeInvite, setup: `UPDATE auth_tokens SET expires_at = now() - interval '1 second'`, wantErr: ErrInvalidToken},
		{name: "disabled user", purpose: purposeInvite, setup: `UPDATE users SET disabled_at = now()`, wantErr: ErrInvalidToken},
		{name: "used", purpose: purposeInvite, setup: `UPDATE auth_tokens SET consumed_at = now()`, wantErr: ErrInvalidToken},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			svc, pool, userID := withTestUser(t)
			if tt.email != "" {
				_, err := pool.Exec(t.Context(), `UPDATE users SET email = $1`, tt.email)
				require.NoError(t, err)
			}
			token, err := insertToken(t, pool, userID, tt.purpose)
			require.NoError(t, err)
			if tt.setup != "" {
				_, err := pool.Exec(t.Context(), tt.setup)
				require.NoError(t, err)
			}
			if tt.token != nil {
				token = tt.token(token)
			}

			got, err := svc.PreviewLink(t.Context(), token)

			if tt.wantErr != nil {
				assert.ErrorIs(t, err, tt.wantErr)
				return
			}
			require.NoError(t, err)
			assert.Equal(t, tt.want, got)
			_, err = svc.SetPasswordWithToken(t.Context(), SetPasswordInput{Token: token, Password: newPassword})
			assert.NoError(t, err, "previewing doesn't use the link")
		})
	}
}
