package auth

import (
	"context"
	"errors"
	"strings"
	"sync"
	"testing"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"

	"github.com/kdelpe/family-hub/internal/mail"
	mailmocks "github.com/kdelpe/family-hub/internal/mail/mocks"
)

func TestCloseAccount(t *testing.T) {
	const (
		// The closing login is a member linked to Odile, who has a phone and an address.
		linked = `WITH p AS (INSERT INTO persons (first_name, last_name, nickname) VALUES ('Odile', 'Pluviose', 'Dodo') RETURNING id)
			UPDATE users SET person_id = (SELECT id FROM p);
			INSERT INTO contact_methods (person_id, kind, value, visibility)
			SELECT person_id, k, '1 Main St', 'hidden' FROM users, unnest(ARRAY['phone', 'address']) k`
		otherAdmin = `INSERT INTO users (email, role, password_hash, password_changed_at)
			VALUES ('admin@example.com', 'admin', 'x', now()), ('invited-admin@example.com', 'admin', NULL, NULL)`
		makeAdmin = `UPDATE users SET role = 'admin' WHERE email = 'test@example.com'`
		// The admin was shown Odile's phone, and still waits on her WhatsApp.
		asked = `INSERT INTO contact_requests (requester_id, person_id, kind, status)
			SELECT a.id, u.person_id, k, s FROM users a, users u, (VALUES ('phone', 'shared'), ('whatsapp', 'pending')) v(k, s)
			WHERE a.email = 'admin@example.com' AND u.email = 'test@example.com'`
		personDeleted = `UPDATE persons SET deleted_at = now()`
	)
	tests := []struct {
		name         string
		setup        []string
		current      string
		removeAll    bool
		wantErr      error
		wantMailTo   []string
		wantContacts int
		wantSubject  string
		wantBody     string
	}{
		{name: "a member closes, keeping their contacts on file", setup: []string{linked, otherAdmin, asked}, current: testPassword,
			wantMailTo: []string{"admin@example.com"}, wantContacts: 2,
			wantSubject: "Odile Pluviose “Dodo” closed their family hub account", wantBody: "Their place in the family tree stays; their sign-in was removed."},
		{name: "a member closes and removes their contacts", setup: []string{linked, otherAdmin}, current: testPassword, removeAll: true,
			wantMailTo: []string{"admin@example.com"}, wantContacts: 0, wantBody: "Their place in the family tree stays; their sign-in and contact details were removed."},
		{name: "a login not linked to anyone is named by its email", setup: []string{otherAdmin}, current: testPassword,
			wantMailTo: []string{"admin@example.com"}, wantSubject: "test@example.com closed their family hub account",
			wantBody: "account on the family hub. Their sign-in was removed."},
		{name: "a person deleted from the tree since isn't named", setup: []string{linked, otherAdmin, personDeleted}, current: testPassword,
			wantMailTo: []string{"admin@example.com"}, wantContacts: 2, wantSubject: "test@example.com closed their family hub account",
			wantBody: "account on the family hub. Their sign-in was removed."},
		{name: "an admin closes while another admin can sign in", setup: []string{makeAdmin, otherAdmin}, current: testPassword,
			wantMailTo: []string{"admin@example.com"}},
		{name: "the last admin who can sign in can't", setup: []string{makeAdmin, linked,
			`INSERT INTO users (email, role) VALUES ('invited-admin@example.com', 'admin')`}, current: testPassword, wantErr: ErrLastAdmin, wantContacts: 2},
		{name: "wrong password", setup: []string{linked}, current: "not the password", wantErr: ErrInvalidCredentials, wantContacts: 2},
		{name: "signed out meanwhile", setup: []string{linked, `DELETE FROM sessions`}, current: testPassword, wantErr: ErrNoSession, wantContacts: 2},
		{name: "with no admin left to tell, nobody is mailed", setup: []string{linked}, current: testPassword, wantContacts: 2},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			svc, pool, userID := withTestUser(t)
			this, err := NewSessions(pool).Create(t.Context(), userID, "this device")
			require.NoError(t, err)
			for _, sql := range tt.setup {
				_, err := pool.Exec(t.Context(), sql)
				require.NoError(t, err)
			}
			var personID *uuid.UUID
			require.NoError(t, pool.QueryRow(t.Context(), `SELECT person_id FROM users WHERE id = $1`, userID).Scan(&personID))
			mailer := mailmocks.NewMailer(t)
			var (
				mu   sync.Mutex
				sent []mail.Message
			)
			for range tt.wantMailTo {
				mailer.EXPECT().Send(mock.Anything, mock.Anything).Run(func(_ context.Context, msg mail.Message) {
					mu.Lock()
					defer mu.Unlock()
					sent = append(sent, msg)
				}).Return(nil).Once()
			}

			err = NewAccountClosures(svc, mailer).Close(t.Context(), CloseAccountInput{
				UserID: userID, SessionToken: this, CurrentPassword: tt.current, RemoveContacts: tt.removeAll,
			})

			require.ErrorIs(t, err, tt.wantErr)
			gone := tt.wantErr == nil
			assert.Equal(t, !gone, count(t, pool, `SELECT count(*) FROM users WHERE email = 'test@example.com'`) == 1, "the login")
			if gone {
				assert.Zero(t, count(t, pool, `SELECT count(*) FROM sessions`), "every session of it")
				assert.Zero(t, count(t, pool, `SELECT count(*) FROM contact_requests`), "requests for their details, which nobody is left to answer")
			}
			if personID != nil {
				assert.Equal(t, 1, count(t, pool, `SELECT count(*) FROM persons`), "their place in the tree stays")
				assert.Equal(t, tt.wantContacts, count(t, pool, `SELECT count(*) FROM contact_methods`))
			}
			var to []string
			for _, msg := range sent {
				to = append(to, msg.To)
				if tt.wantSubject != "" {
					assert.Equal(t, tt.wantSubject, msg.Subject)
				}
				assert.Contains(t, msg.Body, tt.wantBody)
			}
			assert.Equal(t, tt.wantMailTo, to)
		})
	}
}

func TestClosingStaysClosedWhenTheAdminEmailFails(t *testing.T) {
	svc, pool, userID := withTestUser(t)
	this, err := NewSessions(pool).Create(t.Context(), userID, "this device")
	require.NoError(t, err)
	_, err = pool.Exec(t.Context(), `INSERT INTO users (email, role, password_hash, password_changed_at) VALUES ('admin@example.com', 'admin', 'x', now())`)
	require.NoError(t, err)
	mailer := mailmocks.NewMailer(t)
	mailer.EXPECT().Send(mock.Anything, mock.Anything).Return(errors.New("smtp: 451")).Once()

	err = NewAccountClosures(svc, mailer).Close(t.Context(), CloseAccountInput{UserID: userID, SessionToken: this, CurrentPassword: testPassword})

	require.NoError(t, err)
	assert.Zero(t, count(t, pool, `SELECT count(*) FROM users WHERE email = 'test@example.com'`))
}

func TestALongNameStillFitsTheSubject(t *testing.T) {
	name := strings.Repeat("Jean-Robert ", 20) + "Pluviose"
	mailer := mailmocks.NewMailer(t)
	var sent mail.Message
	mailer.EXPECT().Send(mock.Anything, mock.Anything).Run(func(_ context.Context, msg mail.Message) { sent = msg }).Return(nil).Once()

	NewAccountClosures(nil, mailer).tellAdmins(t.Context(), closedAccount{name: name, admins: []string{"admin@example.com"}})

	assert.LessOrEqual(t, utf8.RuneCountInString(sent.Subject), 200, "the mail's limit")
	assert.True(t, strings.HasSuffix(sent.Subject, "… closed their family hub account"), sent.Subject)
	assert.Contains(t, sent.Body, name, "the body keeps the whole name")
}

// A contact write holds the person, then the login. The close must take them in that order too, or the two
// deadlock: deleting the login also clears created_by on the person it made.
func TestClosingWaitsForAContactWriteOnTheirPerson(t *testing.T) {
	svc, pool, userID := withTestUser(t)
	this, err := NewSessions(pool).Create(t.Context(), userID, "this device")
	require.NoError(t, err)
	var personID uuid.UUID
	require.NoError(t, pool.QueryRow(t.Context(), `INSERT INTO persons (first_name, created_by) VALUES ('Odile', $1) RETURNING id`, userID).Scan(&personID))
	_, err = pool.Exec(t.Context(), `UPDATE users SET person_id = $1 WHERE id = $2`, personID, userID)
	require.NoError(t, err)
	write, err := pool.Begin(t.Context())
	require.NoError(t, err)
	t.Cleanup(func() { _ = write.Rollback(context.Background()) })
	_, err = write.Exec(t.Context(), `SELECT 1 FROM persons WHERE id = $1 FOR NO KEY UPDATE`, personID)
	require.NoError(t, err)
	var writePID int
	require.NoError(t, write.QueryRow(t.Context(), `SELECT pg_backend_pid()`).Scan(&writePID))

	done := make(chan error, 1)
	go func() {
		done <- NewAccountClosures(svc, mailmocks.NewMailer(t)).Close(t.Context(), CloseAccountInput{
			UserID: userID, SessionToken: this, CurrentPassword: testPassword, RemoveContacts: true,
		})
	}()
	require.Eventually(t, func() bool {
		var blocked bool
		require.NoError(t, pool.QueryRow(t.Context(), `SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid)))`, writePID).Scan(&blocked))
		return blocked
	}, 5*time.Second, 10*time.Millisecond, "the close waits on the person")
	_, err = write.Exec(t.Context(), `SELECT 1 FROM users WHERE id = $1 FOR SHARE`, userID)
	require.NoError(t, err, "the write still gets the login")
	_, err = write.Exec(t.Context(), `INSERT INTO contact_methods (person_id, kind, value, visibility) VALUES ($1, 'phone', '+1 555 010 0000', 'hidden')`, personID)
	require.NoError(t, err)
	require.NoError(t, write.Commit(t.Context()))

	require.NoError(t, <-done)
	assert.Zero(t, count(t, pool, `SELECT count(*) FROM contact_methods`), "removed with the rest")
}
