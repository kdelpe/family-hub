package admin

import (
	"context"
	"errors"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"

	"github.com/kdelpe/family-hub/internal/auth"
	"github.com/kdelpe/family-hub/internal/database"
	"github.com/kdelpe/family-hub/internal/mail"
	mailmocks "github.com/kdelpe/family-hub/internal/mail/mocks"
	"github.com/kdelpe/family-hub/internal/testdb"
)

const (
	otherAdminEmail = "admin@example.com"
	// This test's user becomes the only enabled admin.
	onlyAdmin = `UPDATE users SET role = 'admin', disabled_at = CASE WHEN id = $1 THEN NULL ELSE now() END`
	// The other admin never set up, so this test's user is the only admin who can sign in.
	invitedOtherAdmin = `UPDATE users SET role = 'admin',
		password_hash = CASE WHEN id = $1 THEN password_hash END, password_changed_at = CASE WHEN id = $1 THEN password_changed_at END`
)

func TestUpdate(t *testing.T) {
	ptr := func(s string) *string { return &s }
	yes, no := true, false

	tests := []struct {
		name           string
		setup          string
		in             UpdateInput
		wantInviteSent bool
		sendErr        error
		wantErr        error
		wantEmail      string
		wantRole       string
		wantStatus     string
		wantRevoked    bool
	}{
		{name: "made an admin", in: UpdateInput{Role: ptr(auth.RoleAdmin)}, wantEmail: testEmail, wantRole: auth.RoleAdmin, wantStatus: StatusActive},
		{name: "disabled", in: UpdateInput{Disabled: &yes}, wantEmail: testEmail, wantRole: auth.RoleMember, wantStatus: StatusDisabled, wantRevoked: true},
		{name: "enabled again", setup: `UPDATE users SET disabled_at = now() WHERE id = $1`, in: UpdateInput{Disabled: &no},
			wantEmail: testEmail, wantRole: auth.RoleMember, wantStatus: StatusActive},
		{name: "a new email starts over with an invite", in: UpdateInput{Email: ptr(" New@Example.COM ")}, wantInviteSent: true,
			wantEmail: "new@example.com", wantRole: auth.RoleMember, wantStatus: StatusInvited, wantRevoked: true},
		{name: "a new email while enabling", setup: `UPDATE users SET disabled_at = now() WHERE id = $1`, in: UpdateInput{Email: ptr("new@example.com"), Disabled: &no}, wantInviteSent: true,
			wantEmail: "new@example.com", wantRole: auth.RoleMember, wantStatus: StatusInvited, wantRevoked: true},
		{name: "the same email isn't a change", in: UpdateInput{Email: ptr("TEST@example.com"), Disabled: &yes},
			wantEmail: testEmail, wantRole: auth.RoleMember, wantStatus: StatusDisabled, wantRevoked: true},
		{name: "a disabled user's email", setup: `UPDATE users SET disabled_at = now() WHERE id = $1`, in: UpdateInput{Email: ptr("new@example.com")}, wantErr: ErrDisabledEmailChange},
		{name: "a new email while disabling", in: UpdateInput{Email: ptr("new@example.com"), Disabled: &yes}, wantErr: ErrDisabledEmailChange},
		{name: "email taken", in: UpdateInput{Email: ptr(otherAdminEmail)}, wantErr: ErrEmailTaken},
		{name: "invite not sent changes nothing", in: UpdateInput{Email: ptr("new@example.com")}, wantInviteSent: true, sendErr: errors.New("smtp: 550"), wantErr: ErrEmailNotSent},
		{name: "invalid email", in: UpdateInput{Email: ptr("Test <new@example.com>")}, wantErr: ErrInvalidEmail},
		{name: "unknown role", in: UpdateInput{Role: ptr("owner")}, wantErr: ErrInvalidRole},
		{name: "nothing to change", wantErr: ErrNoChanges},
		{name: "demoting another admin", setup: `UPDATE users SET role = 'admin' WHERE id = $1`, in: UpdateInput{Role: ptr(auth.RoleMember)},
			wantEmail: testEmail, wantRole: auth.RoleMember, wantStatus: StatusActive},
		{name: "the last admin can't be demoted", setup: onlyAdmin,
			in: UpdateInput{Role: ptr(auth.RoleMember)}, wantErr: ErrLastAdmin},
		{name: "the last admin can't be disabled", setup: onlyAdmin,
			in: UpdateInput{Disabled: &yes}, wantErr: ErrLastAdmin},
		{name: "the last admin can't get a new email", setup: onlyAdmin, in: UpdateInput{Email: ptr("new@example.com")}, wantErr: ErrLastAdmin},
		{name: "an admin who never set up doesn't count", setup: invitedOtherAdmin, in: UpdateInput{Role: ptr(auth.RoleMember)}, wantErr: ErrLastAdmin},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			pool, id := withAccounts(t)
			if tt.setup != "" {
				_, err := pool.Exec(t.Context(), tt.setup, id)
				require.NoError(t, err)
			}
			before := accountState(t, pool, id)
			mailer := mailmocks.NewMailer(t)
			var sent mail.Message
			if tt.wantInviteSent {
				mailer.EXPECT().Send(mock.Anything, mock.Anything).Run(func(_ context.Context, msg mail.Message) { sent = msg }).Return(tt.sendErr).Once()
			}
			tt.in.ID, tt.in.ActorID = id, userID(t, pool, otherAdminEmail)

			got, err := NewUsers(pool, mailer, testBaseURL).Update(t.Context(), tt.in)

			if tt.wantErr != nil {
				require.ErrorIs(t, err, tt.wantErr)
				assert.Equal(t, before, accountState(t, pool, id), "nothing changed")
				return
			}
			require.NoError(t, err)
			assert.Equal(t, id, got.ID)
			assert.Equal(t, tt.wantEmail, got.Email)
			assert.Equal(t, tt.wantRole, got.Role)
			assert.Equal(t, tt.wantStatus, got.Status)
			assert.Equal(t, got, listed(t, pool, id), "the same as the list shows")
			sessions, resets := countFor(t, pool, `SELECT count(*) FROM sessions WHERE user_id = $1`, id), countFor(t, pool, `SELECT count(*) FROM auth_tokens WHERE user_id = $1 AND purpose = 'password_reset'`, id)
			if tt.wantRevoked {
				assert.Zero(t, sessions, "signed out")
				assert.Zero(t, resets, "links voided")
			} else {
				assert.Equal(t, 1, sessions)
				assert.Equal(t, 1, resets)
			}
			if !tt.wantInviteSent {
				return
			}
			assert.Equal(t, tt.wantEmail, sent.To)
			assert.Equal(t, inviteSubject, sent.Subject)
			require.NotNil(t, got.InviteExpiresAt)
			assert.Equal(t, "|", credentials(t, pool, id), "the old password is gone")
			user, err := auth.NewService(pool, auth.NewHasher()).SetPasswordWithToken(t.Context(), auth.SetPasswordInput{Token: inviteToken(t, sent.Body), Password: testPassword})
			require.NoError(t, err, "the new address's invite sets a password")
			assert.Equal(t, tt.wantEmail, user.Email)
		})
	}
}

func TestUpdateLinksAPerson(t *testing.T) {
	tests := []struct {
		name string
		// linked is who the user is linked to before the update: "", "Rosa" or "Jean".
		linked  string
		to      string
		unlink  bool
		wantErr error
		want    string
	}{
		{name: "linked", to: "Rosa", want: "Rosa"},
		{name: "linked to someone else", linked: "Rosa", to: "Jean", want: "Jean"},
		{name: "the same person again", linked: "Rosa", to: "Rosa", want: "Rosa"},
		{name: "unlinked", linked: "Rosa", unlink: true},
		{name: "an unknown person", to: "unknown", wantErr: ErrPersonNotFound},
		{name: "a deleted person", to: "Gone", wantErr: ErrPersonNotFound},
		{name: "a person with another login", linked: "Rosa", to: "Taken", wantErr: ErrPersonTaken},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			pool, id := withAccounts(t)
			people := map[string]uuid.UUID{"unknown": uuid.New()}
			for _, name := range []string{"Rosa", "Jean", "Gone", "Taken"} {
				var pid uuid.UUID
				require.NoError(t, pool.QueryRow(t.Context(), `INSERT INTO persons (first_name) VALUES ($1) RETURNING id`, name).Scan(&pid))
				people[name] = pid
			}
			_, err := pool.Exec(t.Context(), `UPDATE persons SET deleted_at = now() WHERE id = $1`, people["Gone"])
			require.NoError(t, err)
			_, err = pool.Exec(t.Context(), `UPDATE users SET person_id = $1 WHERE email = $2`, people["Taken"], otherAdminEmail)
			require.NoError(t, err)
			if tt.linked != "" {
				_, err := pool.Exec(t.Context(), `UPDATE users SET person_id = $1 WHERE id = $2`, people[tt.linked], id)
				require.NoError(t, err)
			}
			before := accountState(t, pool, id)
			in := UpdateInput{ID: id, SetPerson: true}
			if !tt.unlink {
				pid := people[tt.to]
				in.PersonID = &pid
			}

			got, err := NewUsers(pool, nil, testBaseURL).Update(t.Context(), in)

			if tt.wantErr != nil {
				require.ErrorIs(t, err, tt.wantErr)
				assert.Equal(t, before, accountState(t, pool, id), "nothing changed")
				return
			}
			require.NoError(t, err)
			if tt.want == "" {
				assert.Nil(t, got.Person)
			} else {
				assert.Equal(t, &LinkedPerson{ID: people[tt.want], FirstName: tt.want}, got.Person)
			}
			assert.Equal(t, got, listed(t, pool, id), "the same as the list shows")
			assert.Equal(t, 1, countFor(t, pool, `SELECT count(*) FROM sessions WHERE user_id = $1`, id), "linking signs nobody out")
		})
	}
}

func TestUpdateKeepsTheLoginEmailContact(t *testing.T) {
	newAddress := "new@example.com"
	tests := []struct {
		name   string
		setup  string
		linked bool
		listed string
		link   bool
		email  *string
		want   []string
	}{
		{name: "a new email moves the contact", linked: true, listed: "test@example.com|family", email: &newAddress, want: []string{"new@example.com|family"}},
		{name: "linking a signed-up login adds it", link: true, want: []string{"test@example.com|hidden"}},
		{name: "linking one that never signed up waits for its sign-up", setup: notSetUp, link: true},
		{name: "linking with a new email waits for its sign-up", link: true, email: &newAddress},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			pool, id := withAccounts(t)
			if tt.setup != "" {
				_, err := pool.Exec(t.Context(), tt.setup, id)
				require.NoError(t, err)
			}
			var rosa uuid.UUID
			require.NoError(t, pool.QueryRow(t.Context(), `INSERT INTO persons (first_name) VALUES ('Rosa') RETURNING id`).Scan(&rosa))
			if tt.linked {
				_, err := pool.Exec(t.Context(), `UPDATE users SET person_id = $1 WHERE id = $2`, rosa, id)
				require.NoError(t, err)
			}
			if tt.listed != "" {
				_, err := pool.Exec(t.Context(), `INSERT INTO contact_methods (person_id, kind, value, visibility)
					VALUES ($1, 'email', split_part($2, '|', 1), split_part($2, '|', 2))`, rosa, tt.listed)
				require.NoError(t, err)
			}
			mailer := mailmocks.NewMailer(t)
			if tt.email != nil {
				mailer.EXPECT().Send(mock.Anything, mock.Anything).Return(nil).Once()
			}
			in := UpdateInput{ID: id, ActorID: userID(t, pool, otherAdminEmail), Email: tt.email, SetPerson: tt.link}
			if tt.link {
				in.PersonID = &rosa
			}

			_, err := NewUsers(pool, mailer, testBaseURL).Update(t.Context(), in)

			require.NoError(t, err)
			rows, err := pool.Query(t.Context(), `SELECT value || '|' || visibility FROM contact_methods ORDER BY value`)
			require.NoError(t, err)
			got, err := pgx.CollectRows(rows, pgx.RowTo[string])
			require.NoError(t, err)
			if len(tt.want) == 0 {
				assert.Empty(t, got)
			} else {
				assert.Equal(t, tt.want, got)
			}
		})
	}
}

func TestUpdateKeepsAnAdminWhenTwoDemoteEachOther(t *testing.T) {
	pool, id := withAccounts(t)
	_, err := pool.Exec(t.Context(), `UPDATE users SET role = 'admin' WHERE id = $1`, id)
	require.NoError(t, err)
	other := userID(t, pool, otherAdminEmail)
	member := auth.RoleMember
	users := NewUsers(pool, nil, testBaseURL)

	errs := make(chan error, 2)
	for _, target := range []uuid.UUID{id, other} {
		go func() {
			_, err := users.Update(t.Context(), UpdateInput{ID: target, Role: &member})
			errs <- err
		}()
	}
	var refused int
	for range 2 {
		if err := <-errs; err != nil {
			require.ErrorIs(t, err, ErrLastAdmin)
			refused++
		}
	}

	assert.Equal(t, 1, refused)
	var admins int
	require.NoError(t, pool.QueryRow(t.Context(), `SELECT count(*) FROM users WHERE role = 'admin'`).Scan(&admins))
	assert.Equal(t, 1, admins)
}

func TestUpdateUnknownUser(t *testing.T) {
	pool, _ := withAccounts(t)
	member := auth.RoleMember

	_, err := NewUsers(pool, nil, testBaseURL).Update(t.Context(), UpdateInput{ID: uuid.New(), Role: &member})

	assert.ErrorIs(t, err, ErrUserNotFound)
}

// withAccounts adds another enabled admin and a member with a password, a session and a reset link.
func withAccounts(t *testing.T) (*pgxpool.Pool, uuid.UUID) {
	t.Helper()
	pool := testdb.MigratedPool(t, database.MigrateUp)
	_, err := pool.Exec(t.Context(), `INSERT INTO users (email, role, password_hash, password_changed_at) VALUES ($1, 'admin', 'hash', now())`, otherAdminEmail)
	require.NoError(t, err)
	id := insertUser(t, pool, testEmail)
	for _, sql := range []string{
		`UPDATE users SET password_hash = 'hash', password_changed_at = now() WHERE id = $1`,
		`INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (sha256($1::uuid::text::bytea), $1::uuid, now() + interval '1 day')`,
		`INSERT INTO auth_tokens (user_id, purpose, token_hash, expires_at) VALUES ($1::uuid, 'password_reset', sha256($1::uuid::text::bytea), now() + interval '30 minutes')`,
	} {
		_, err := pool.Exec(t.Context(), sql, id)
		require.NoError(t, err)
	}
	return pool, id
}

func accountState(t *testing.T, pool *pgxpool.Pool, id uuid.UUID) string {
	t.Helper()
	var state string
	require.NoError(t, pool.QueryRow(t.Context(), `SELECT concat_ws('|', u.email, u.role, u.disabled_at, u.password_hash, u.person_id,
		(SELECT count(*) FROM sessions WHERE user_id = u.id), (SELECT count(*) FROM auth_tokens WHERE user_id = u.id))
		FROM users u WHERE id = $1`, id).Scan(&state))
	return state
}

func credentials(t *testing.T, pool *pgxpool.Pool, id uuid.UUID) string {
	t.Helper()
	var creds string
	require.NoError(t, pool.QueryRow(t.Context(), `SELECT concat(password_hash, '|', password_changed_at) FROM users WHERE id = $1`, id).Scan(&creds))
	return creds
}

func listed(t *testing.T, pool *pgxpool.Pool, id uuid.UUID) Account {
	t.Helper()
	page, err := NewUsers(pool, nil, testBaseURL).List(t.Context(), ListInput{Limit: DefaultPageSize})
	require.NoError(t, err)
	for _, a := range page.Accounts {
		if a.ID == id {
			return a
		}
	}
	t.Fatalf("user %s not listed", id)
	return Account{}
}

func userID(t *testing.T, pool *pgxpool.Pool, email string) uuid.UUID {
	t.Helper()
	var id uuid.UUID
	require.NoError(t, pool.QueryRow(t.Context(), `SELECT id FROM users WHERE email = $1`, email).Scan(&id))
	return id
}

func countFor(t *testing.T, pool *pgxpool.Pool, sql string, id uuid.UUID) int {
	t.Helper()
	var n int
	require.NoError(t, pool.QueryRow(t.Context(), sql, id).Scan(&n))
	return n
}

func TestAnAdminChangingTheirOwnEmailStaysTheSender(t *testing.T) {
	pool, _ := withAccounts(t)
	self := userID(t, pool, otherAdminEmail)
	var maya uuid.UUID
	require.NoError(t, pool.QueryRow(t.Context(), `INSERT INTO persons (first_name, last_name) VALUES ('Maya', 'Pluviose') RETURNING id`).Scan(&maya))
	// A second admin who can sign in, so this one may change their email.
	_, err := pool.Exec(t.Context(), `UPDATE users SET role = 'admin' WHERE email = $1`, testEmail)
	require.NoError(t, err)
	_, err = pool.Exec(t.Context(), `UPDATE users SET person_id = $1 WHERE id = $2`, maya, self)
	require.NoError(t, err)
	mailer := mailmocks.NewMailer(t)
	var sent mail.Message
	mailer.EXPECT().Send(mock.Anything, mock.Anything).Run(func(_ context.Context, msg mail.Message) { sent = msg }).Return(nil).Once()
	email := "maya@example.com"

	_, err = NewUsers(pool, mailer, testBaseURL).Update(t.Context(), UpdateInput{ID: self, ActorID: self, Email: &email})

	require.NoError(t, err)
	assert.Equal(t, "Maya invited you to the family hub", sent.Subject)
	var from *uuid.UUID
	require.NoError(t, pool.QueryRow(t.Context(), `SELECT from_person_id FROM auth_tokens WHERE user_id = $1 AND purpose = 'invite'`, self).Scan(&from))
	assert.Equal(t, &maya, from)
}
