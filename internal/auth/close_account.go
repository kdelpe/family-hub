package auth

import (
	"context"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/rs/zerolog"

	"github.com/kdelpe/family-hub/internal/database/gen"
	"github.com/kdelpe/family-hub/internal/mail"
)

// LastAdminLockKey serializes every change that could leave no admin who can sign in (Members & invites, closing).
const LastAdminLockKey = 7_004_001

const (
	closedSubject = "%s closed their family hub account"
	closedBody    = `Bonjou,

%s closed their account on the family hub. Their place in the family tree stays; %s.

To welcome them back, invite them again from Members & invites.
`
)

var ErrLastAdmin = errors.New("the last admin who can sign in can't close their account")

type CloseAccountInput struct {
	UserID uuid.UUID
	// This device's session: it must still be live, as for a password change.
	SessionToken    string
	CurrentPassword string
	// Their contact details (phones, addresses, social accounts) go too; their place in the tree never does.
	RemoveContacts bool
}

// AccountClosures lets people close their own login (§5): the person it's linked to stays in the tree.
type AccountClosures struct {
	svc    *Service
	mailer mail.Mailer
}

func NewAccountClosures(svc *Service, mailer mail.Mailer) *AccountClosures {
	return &AccountClosures{svc: svc, mailer: mailer}
}

type closedAccount struct {
	name            string
	removedContacts bool
	admins          []string
}

// Close checks the password, then removes the login; the admins are told by email. A failed email doesn't undo it.
func (c *AccountClosures) Close(ctx context.Context, in CloseAccountInput) error {
	var closed closedAccount
	err := c.svc.withCurrentPassword(ctx, in.UserID, in.SessionToken, func(session gen.SessionActiveParams) error {
		var err error
		closed, err = c.svc.closeAccount(ctx, in, session)
		return err
	})
	if err != nil {
		return err
	}
	c.tellAdmins(context.WithoutCancel(ctx), closed)
	return nil
}

func (s *Service) closeAccount(ctx context.Context, in CloseAccountInput, session gen.SessionActiveParams) (closedAccount, error) {
	found, err := s.checkCurrentPassword(ctx, gen.New(s.pool), in.UserID, in.CurrentPassword, func(string) error { return nil })
	if err != nil {
		return closedAccount{}, err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return closedAccount{}, fmt.Errorf("begin close account: %w", err)
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	qtx := gen.New(tx)
	if err := s.lockUnchanged(ctx, tx, qtx, found, in.UserID, session); err != nil {
		return closedAccount{}, err
	}
	user, err := qtx.GetUser(ctx, in.UserID)
	if err != nil {
		return closedAccount{}, fmt.Errorf("get user: %w", err)
	}
	if user.Role == RoleAdmin {
		if err := RequireAnotherAdmin(ctx, tx, qtx); err != nil {
			return closedAccount{}, err
		}
	}
	closed := closedAccount{name: found.Email}
	switch person, err := qtx.LinkedPersonName(ctx, in.UserID); {
	case errors.Is(err, pgx.ErrNoRows):
	case err != nil:
		return closedAccount{}, fmt.Errorf("get linked person: %w", err)
	default:
		closed.name = DisplayName(person.FirstName, person.LastName, person.Nickname)
	}
	if in.RemoveContacts && user.PersonID != nil {
		if _, err := qtx.DeletePersonContacts(ctx, *user.PersonID); err != nil {
			return closedAccount{}, fmt.Errorf("delete contacts: %w", err)
		}
		closed.removedContacts = true
	}
	if closed.admins, err = qtx.UsableAdminEmailsExcept(ctx, in.UserID); err != nil {
		return closedAccount{}, fmt.Errorf("list admins: %w", err)
	}
	if err := qtx.DeleteUser(ctx, in.UserID); err != nil {
		return closedAccount{}, fmt.Errorf("delete user: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return closedAccount{}, fmt.Errorf("commit close account: %w", err)
	}
	return closed, nil
}

func (c *AccountClosures) tellAdmins(ctx context.Context, closed closedAccount) {
	removed := "their sign-in was removed"
	if closed.removedContacts {
		removed = "their sign-in and contact details were removed"
	}
	body := fmt.Sprintf(closedBody, closed.name, removed)
	for _, to := range closed.admins {
		if err := c.mailer.Send(ctx, mail.Message{To: to, Subject: fmt.Sprintf(closedSubject, closed.name), Body: body}); err != nil {
			zerolog.Ctx(ctx).Error().Err(err).Msg("tell an admin of a closed account")
		}
	}
}

// RequireAnotherAdmin refuses a change that would leave no admin who can sign in; call it inside tx.
func RequireAnotherAdmin(ctx context.Context, tx pgx.Tx, q *gen.Queries) error {
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock($1)`, int64(LastAdminLockKey)); err != nil {
		return fmt.Errorf("lock admins: %w", err)
	}
	// Counted after the lock, so it sees a change that held it before.
	admins, err := q.CountUsableAdmins(ctx)
	if err != nil {
		return fmt.Errorf("count admins: %w", err)
	}
	if admins <= 1 {
		return ErrLastAdmin
	}
	return nil
}

// DisplayName is how the app writes a name in a line of text: Jean-Robert Pluviose “Ti Bob”.
func DisplayName(first string, last, nickname *string) string {
	name := mail.OneLine(FullName(first, last))
	if nickname != nil {
		if n := mail.OneLine(*nickname); n != "" {
			name += " “" + n + "”"
		}
	}
	return name
}
