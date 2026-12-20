package auth

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"

	"github.com/kdelpe/family-hub/internal/mail"
	mailmocks "github.com/kdelpe/family-hub/internal/mail/mocks"
)

const newEmail = "new@example.com"

func TestRequestEmailChange(t *testing.T) {
	tests := []struct {
		name     string
		setup    string
		current  string
		email    string
		sendErr  error
		wantErr  error
		wantSend bool
	}{
		{name: "sends a link to the new address", current: testPassword, email: newEmail, wantSend: true},
		{name: "the new email is normalized", current: testPassword, email: "  NEW@Example.com ", wantSend: true},
		{name: "wrong current password", current: "not the password", email: newEmail, wantErr: ErrInvalidCredentials},
		{name: "not an email", current: testPassword, email: "New <new@example.com>", wantErr: ErrInvalidEmail},
		{name: "already their email", current: testPassword, email: " TEST@example.com", wantErr: ErrSameEmail},
		{name: "another login has it", setup: `INSERT INTO users (email, role) VALUES ('new@example.com', 'member')`,
			current: testPassword, email: newEmail, wantErr: ErrEmailTaken},
		{name: "disabled meanwhile", setup: `UPDATE users SET disabled_at = now()`, current: testPassword, email: newEmail, wantErr: ErrNoSession},
		{name: "this session signed out meanwhile", setup: `DELETE FROM sessions`, current: testPassword, email: newEmail, wantErr: ErrNoSession},
		{name: "a failed send says so", current: testPassword, email: newEmail, sendErr: errors.New("smtp: 451"), wantErr: ErrEmailNotSent, wantSend: true},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			svc, pool, userID := withTestUser(t)
			this, err := NewSessions(pool).Create(t.Context(), userID, "this device")
			require.NoError(t, err)
			if tt.setup != "" {
				_, err := pool.Exec(t.Context(), tt.setup)
				require.NoError(t, err)
			}
			mailer := mailmocks.NewMailer(t)
			var sent mail.Message
			if tt.wantSend {
				mailer.EXPECT().Send(mock.Anything, mock.Anything).Run(func(_ context.Context, msg mail.Message) { sent = msg }).Return(tt.sendErr).Once()
			}

			err = NewEmailChanges(svc, mailer, testBaseURL).Request(t.Context(), ChangeEmailInput{
				UserID: userID, SessionToken: this, CurrentPassword: tt.current, NewEmail: tt.email,
			})

			require.ErrorIs(t, err, tt.wantErr)
			assert.Equal(t, testEmail, emailOf(t, pool, userID), "nothing changes before the link is used")
			if !tt.wantSend {
				assert.Zero(t, count(t, pool, `SELECT count(*) FROM auth_tokens`))
				return
			}
			assert.Equal(t, 1, count(t, pool, `SELECT count(*) FROM auth_tokens WHERE purpose = 'email_change' AND new_email = 'new@example.com'
				AND expires_at BETWEEN now() + interval '23 hours' AND now() + interval '24 hours'`))
			assert.Equal(t, newEmail, sent.To)
			assert.Equal(t, "Confirm your new email for the family hub", sent.Subject)
			assert.Contains(t, sent.Body, "It works for 24 hours.")
		})
	}
}

func TestConfirmEmailChange(t *testing.T) {
	tests := []struct {
		name     string
		meantime string
		wantErr  error
	}{
		{name: "changes the email and signs out everywhere"},
		{name: "another login took it meanwhile", meantime: `INSERT INTO users (email, role) VALUES ('new@example.com', 'member')`, wantErr: ErrEmailTaken},
		{name: "a password change meanwhile voids the link", meantime: `DELETE FROM auth_tokens`, wantErr: ErrInvalidToken},
		{name: "disabled meanwhile", meantime: `UPDATE users SET disabled_at = now()`, wantErr: ErrInvalidToken},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			svc, pool, userID := withTestUser(t)
			token, _ := requestedChange(t, svc, pool, userID)
			stopToken := stopTokenOf(t, pool, userID)
			if tt.meantime != "" {
				_, err := pool.Exec(t.Context(), tt.meantime)
				require.NoError(t, err)
			}

			email, err := NewEmailChanges(svc, mailmocks.NewMailer(t), testBaseURL).Confirm(t.Context(), token, testPassword)

			if tt.wantErr != nil {
				require.ErrorIs(t, err, tt.wantErr)
				assert.Equal(t, testEmail, emailOf(t, pool, userID))
				return
			}
			require.NoError(t, err)
			assert.Equal(t, newEmail, email)
			assert.Equal(t, newEmail, emailOf(t, pool, userID))
			assert.Zero(t, count(t, pool, `SELECT count(*) FROM sessions`), "every device is signed out")
			assert.Zero(t, count(t, pool, `SELECT count(*) FROM auth_tokens`), "every emailed link stops working")
			assert.NotEqual(t, stopToken, stopTokenOf(t, pool, userID), "old reminder stop links stop working")
			_, _, err = svc.Login(t.Context(), LoginInput{Email: newEmail, Password: testPassword, ClientIP: "192.0.2.1"})
			assert.NoError(t, err, "the same password signs in with the new email")
			_, err = NewEmailChanges(svc, mailmocks.NewMailer(t), testBaseURL).Confirm(t.Context(), token, testPassword)
			assert.ErrorIs(t, err, ErrInvalidToken, "the link works once")
		})
	}
}

func TestConfirmEmailChangeMovesTheLoginEmailContact(t *testing.T) {
	tests := []struct {
		name   string
		listed []string
		want   []string
	}{
		{name: "the contact follows, keeping its switch", listed: []string{"test@example.com|family"}, want: []string{"new@example.com|family"}},
		{name: "one edited to another address stays", listed: []string{"other@example.com|hidden"}, want: []string{"other@example.com|hidden"}},
		{name: "the new address already listed", listed: []string{"new@example.com|family", "test@example.com|hidden"},
			want: []string{"new@example.com|family", "test@example.com|hidden"}},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			svc, pool, userID := withTestUser(t)
			linkTestUser(t, pool, tt.listed...)
			token, _ := requestedChange(t, svc, pool, userID)

			_, err := NewEmailChanges(svc, mailmocks.NewMailer(t), testBaseURL).Confirm(t.Context(), token, testPassword)

			require.NoError(t, err)
			assert.Equal(t, tt.want, emailContacts(t, pool))
		})
	}
}

func TestConfirmNeedsTheCurrentPassword(t *testing.T) {
	svc, pool, userID := withTestUser(t)
	token, _ := requestedChange(t, svc, pool, userID)
	changes := NewEmailChanges(svc, mailmocks.NewMailer(t), testBaseURL)

	_, err := changes.Confirm(t.Context(), token, "not the password")
	require.ErrorIs(t, err, ErrInvalidCredentials)
	assert.Equal(t, testEmail, emailOf(t, pool, userID), "whoever got a mistyped link can't take the login")
	for range wrongPasswordsPerLink - 2 {
		_, err = changes.Confirm(t.Context(), token, "not the password")
		require.ErrorIs(t, err, ErrInvalidCredentials)
	}
	_, err = changes.Confirm(t.Context(), token, testPassword)
	assert.NoError(t, err, "the right password on the last try still works for its owner")
}

func TestConfirmChecksOnePasswordAtATimePerLink(t *testing.T) {
	svc, pool, userID := withTestUser(t)
	token, _ := requestedChange(t, svc, pool, userID)
	changes := NewEmailChanges(svc, mailmocks.NewMailer(t), testBaseURL)
	found, err := svc.usableToken(t.Context(), token, purposeEmailChange)
	require.NoError(t, err)
	changes.checking.Store(found.ID, struct{}{})

	_, err = changes.Confirm(t.Context(), token, "not the password")

	require.ErrorIs(t, err, ErrBusy)
	assert.Equal(t, 1, count(t, pool, `SELECT count(*) FROM auth_tokens WHERE wrong_passwords = 0`), "nothing was checked or counted")
}

func TestConfirmVoidsTheLinkAfterTooManyWrongPasswords(t *testing.T) {
	svc, pool, userID := withTestUser(t)
	token, _ := requestedChange(t, svc, pool, userID)
	changes := NewEmailChanges(svc, mailmocks.NewMailer(t), testBaseURL)
	for range wrongPasswordsPerLink - 1 {
		_, err := changes.Confirm(t.Context(), token, "not the password")
		require.ErrorIs(t, err, ErrInvalidCredentials)
	}

	_, err := changes.Confirm(t.Context(), token, "not the password")

	require.ErrorIs(t, err, ErrLinkLocked, "the last try says the link is now void")
	_, err = changes.Confirm(t.Context(), token, testPassword)
	assert.ErrorIs(t, err, ErrInvalidToken)
	assert.Zero(t, count(t, pool, `SELECT count(*) FROM auth_tokens WHERE purpose = 'email_change'`), "the link is gone")
	assert.Equal(t, testEmail, emailOf(t, pool, userID))
}

func TestLinksOnlyWorkForTheirPurpose(t *testing.T) {
	svc, pool, userID := withTestUser(t)
	emailLink, _ := requestedChange(t, svc, pool, userID)
	resetLink, err := insertToken(t, pool, userID, purposePasswordReset)
	require.NoError(t, err)
	changes := NewEmailChanges(svc, mailmocks.NewMailer(t), testBaseURL)

	_, err = changes.Confirm(t.Context(), resetLink, testPassword)
	assert.ErrorIs(t, err, ErrInvalidToken, "a reset link can't change the email")
	_, err = svc.SetPasswordWithToken(t.Context(), SetPasswordInput{Token: emailLink, Password: newPassword})
	assert.ErrorIs(t, err, ErrInvalidToken, "an email link can't set a password")
	_, err = svc.PreviewLink(t.Context(), emailLink)
	assert.ErrorIs(t, err, ErrInvalidToken)
}

func TestANewerEmailChangeVoidsTheOlderLink(t *testing.T) {
	svc, pool, userID := withTestUser(t)
	first, _ := requestedChange(t, svc, pool, userID)
	second, _ := requestedChange(t, svc, pool, userID)
	changes := NewEmailChanges(svc, mailmocks.NewMailer(t), testBaseURL)

	_, err := changes.Confirm(t.Context(), first, testPassword)
	assert.ErrorIs(t, err, ErrInvalidToken)
	_, err = changes.Confirm(t.Context(), second, testPassword)
	assert.NoError(t, err)
}

// requestedChange asks to move the test user to newEmail and returns the emailed link's token and the session used.
func requestedChange(t *testing.T, svc *Service, pool *pgxpool.Pool, userID uuid.UUID) (token, session string) {
	t.Helper()
	session, err := NewSessions(pool).Create(t.Context(), userID, "this device")
	require.NoError(t, err)
	mailer := mailmocks.NewMailer(t)
	var body string
	mailer.EXPECT().Send(mock.Anything, mock.Anything).Run(func(_ context.Context, msg mail.Message) { body = msg.Body }).Return(nil).Once()
	require.NoError(t, NewEmailChanges(svc, mailer, testBaseURL).Request(t.Context(), ChangeEmailInput{
		UserID: userID, SessionToken: session, CurrentPassword: testPassword, NewEmail: newEmail,
	}))
	return confirmLink(t, body), session
}

func confirmLink(t *testing.T, body string) string {
	t.Helper()
	prefix := testBaseURL + ConfirmEmailPath
	for line := range strings.Lines(body) {
		if token, ok := strings.CutPrefix(strings.TrimSpace(line), prefix); ok {
			return token
		}
	}
	t.Fatalf("no %s link in the email:\n%s", prefix, body)
	return ""
}

func emailOf(t *testing.T, pool *pgxpool.Pool, userID uuid.UUID) string {
	t.Helper()
	var email string
	require.NoError(t, pool.QueryRow(t.Context(), `SELECT email FROM users WHERE id = $1`, userID).Scan(&email))
	return email
}

func stopTokenOf(t *testing.T, pool *pgxpool.Pool, userID uuid.UUID) uuid.UUID {
	t.Helper()
	var token uuid.UUID
	require.NoError(t, pool.QueryRow(t.Context(), `SELECT email_stop_token FROM users WHERE id = $1`, userID).Scan(&token))
	return token
}

func TestEmailChangesAreCappedPerLogin(t *testing.T) {
	tests := []struct {
		name  string
		setup string
		email string
		mails int
		// The first sends fail.
		failFirst int
		// Requests before the cap, if not emailChangesPerUser + failFirst.
		tries int
	}{
		{name: "links sent", email: newEmail, mails: emailChangesPerUser},
		{name: "failed sends don't count, so an outage can't lock them out", email: newEmail, mails: emailChangesPerUser + 2, failFirst: 2},
		{name: "failed sends are capped by tries, as one may have gone out", email: newEmail, mails: emailChangeTriesPerUser,
			failFirst: emailChangeTriesPerUser, tries: emailChangeTriesPerUser},
		{name: "taken addresses count too, so they can't be tested one after another",
			setup: `INSERT INTO users (email, role) VALUES ('new@example.com', 'member')`, email: newEmail},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			svc, pool, userID := withTestUser(t)
			if tt.setup != "" {
				_, err := pool.Exec(t.Context(), tt.setup)
				require.NoError(t, err)
			}
			session, err := NewSessions(pool).Create(t.Context(), userID, "this device")
			require.NoError(t, err)
			mailer := mailmocks.NewMailer(t)
			if tt.failFirst > 0 {
				mailer.EXPECT().Send(mock.Anything, mock.Anything).Return(errors.New("smtp: 451")).Times(tt.failFirst)
			}
			if tt.mails > tt.failFirst {
				mailer.EXPECT().Send(mock.Anything, mock.Anything).Return(nil).Times(tt.mails - tt.failFirst)
			}
			changes := NewEmailChanges(svc, mailer, testBaseURL)
			in := ChangeEmailInput{UserID: userID, SessionToken: session, CurrentPassword: testPassword, NewEmail: tt.email}
			wrong := in
			wrong.CurrentPassword = "not the password"
			require.ErrorIs(t, changes.Request(t.Context(), wrong), ErrInvalidCredentials, "a wrong password doesn't use up the cap")

			tries := emailChangesPerUser + tt.failFirst
			if tt.tries > 0 {
				tries = tt.tries
			}
			for range tries {
				_ = changes.Request(t.Context(), in)
			}
			var limited *RateLimitedError
			assert.ErrorAs(t, changes.Request(t.Context(), in), &limited)
		})
	}
}

func TestAFailedSendKeepsItsLinkInCaseTheMailArrives(t *testing.T) {
	svc, pool, userID := withTestUser(t)
	older, session := requestedChange(t, svc, pool, userID)
	var body string
	mailer := mailmocks.NewMailer(t)
	mailer.EXPECT().Send(mock.Anything, mock.Anything).Run(func(_ context.Context, msg mail.Message) { body = msg.Body }).
		Return(errors.New("smtp: timeout after DATA")).Once()
	changes := NewEmailChanges(svc, mailer, testBaseURL)

	err := changes.Request(t.Context(), ChangeEmailInput{
		UserID: userID, SessionToken: session, CurrentPassword: testPassword, NewEmail: "other@example.com",
	})

	require.ErrorIs(t, err, ErrEmailNotSent)
	_, err = changes.Confirm(t.Context(), older, testPassword)
	assert.ErrorIs(t, err, ErrInvalidToken, "the newer request is the latest choice")
	_, err = changes.Confirm(t.Context(), confirmLink(t, body), testPassword)
	assert.NoError(t, err, "a mail that arrived after all still works")
}

func TestOverlappingEmailChangesLeaveTheNewerLink(t *testing.T) {
	svc, pool, userID := withTestUser(t)
	session, err := NewSessions(pool).Create(t.Context(), userID, "this device")
	require.NoError(t, err)
	in := ChangeEmailInput{UserID: userID, SessionToken: session, CurrentPassword: testPassword, NewEmail: newEmail}
	var secondBody string
	second := mailmocks.NewMailer(t)
	second.EXPECT().Send(mock.Anything, mock.Anything).Run(func(_ context.Context, msg mail.Message) { secondBody = msg.Body }).Return(nil).Once()
	first := mailmocks.NewMailer(t)
	// The second request runs start to finish, cleanup included, while the first is still sending.
	first.EXPECT().Send(mock.Anything, mock.Anything).Run(func(context.Context, mail.Message) {
		require.NoError(t, NewEmailChanges(svc, second, testBaseURL).Request(t.Context(), in))
	}).Return(nil).Once()

	require.NoError(t, NewEmailChanges(svc, first, testBaseURL).Request(t.Context(), in))

	assert.Equal(t, 1, count(t, pool, `SELECT count(*) FROM auth_tokens WHERE purpose = 'email_change'`))
	_, err = NewEmailChanges(svc, mailmocks.NewMailer(t), testBaseURL).Confirm(t.Context(), confirmLink(t, secondBody), testPassword)
	assert.NoError(t, err, "the newer link still works")
}
