package auth

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/rs/zerolog"

	"github.com/kdelpe/family-hub/internal/database/gen"
	"github.com/kdelpe/family-hub/internal/mail"
)

const (
	// Serializes every change that could leave no admin who can sign in (Members & invites, closing).
	lastAdminLockKey = 7_004_001
	// For all the admin emails together, so a slow mail server can't hold the answer once per admin.
	adminMailTimeout = 20 * time.Second
	closedSubject    = "%s closed their family hub account"
	closedBody       = `Bonjou,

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
	mailCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), adminMailTimeout)
	defer cancel()
	c.tellAdmins(mailCtx, closed)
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
	locked, err := s.lockUnchanged(ctx, tx, qtx, found, in.UserID, session)
	if err != nil {
		return closedAccount{}, err
	}
	if locked.Role == RoleAdmin {
		if err := RequireAnotherAdmin(ctx, tx, qtx, ErrLastAdmin); err != nil {
			return closedAccount{}, err
		}
	}
	closed := closedAccount{name: locked.Email}
	if locked.PersonID != nil {
		// A person deleted from the tree since isn't named: they're no longer there to stay.
		switch person, err := qtx.PersonName(ctx, *locked.PersonID); {
		case errors.Is(err, pgx.ErrNoRows):
		case err != nil:
			return closedAccount{}, fmt.Errorf("get linked person: %w", err)
		default:
			closed.name = DisplayName(person.FirstName, person.LastName, person.Nickname)
		}
		if _, err := qtx.DeletePersonContactRequests(ctx, *locked.PersonID); err != nil {
			return closedAccount{}, fmt.Errorf("delete contact requests: %w", err)
		}
		if in.RemoveContacts {
			if _, err := qtx.DeletePersonContacts(ctx, *locked.PersonID); err != nil {
				return closedAccount{}, fmt.Errorf("delete contacts: %w", err)
			}
			closed.removedContacts = true
		}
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

// RequireAnotherAdmin answers refusal when a change would leave no admin who can sign in; call it inside tx.
func RequireAnotherAdmin(ctx context.Context, tx pgx.Tx, q *gen.Queries, refusal error) error {
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock($1)`, int64(lastAdminLockKey)); err != nil {
		return fmt.Errorf("lock admins: %w", err)
	}
	// Counted after the lock, so it sees a change that held it before.
	admins, err := q.CountUsableAdmins(ctx)
	if err != nil {
		return fmt.Errorf("count admins: %w", err)
	}
	if admins <= 1 {
		return refusal
	}
	return nil
}
