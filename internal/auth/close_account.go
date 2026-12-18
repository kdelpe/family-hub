package auth

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/rs/zerolog"

	"github.com/kdelpe/family-hub/internal/database/gen"
	"github.com/kdelpe/family-hub/internal/mail"
)

const (
	// Each admin's email, all sent at once, so a slow mail server holds the answer this long at most.
	adminMailTimeout = 10 * time.Second
	closedSubject    = "%s closed their family hub account"
	// Leaves room in the mail's 200-character subject; the body keeps the whole name.
	maxSubjectName = 120
	closedBody     = `Bonjou,

%s closed their account on the family hub. %s.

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
	inTree          bool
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
	if err := s.setLockTimeout(ctx, tx); err != nil {
		return closedAccount{}, err
	}
	// Person, then login, the order contact writes take: deleting the login also locks the people it made.
	before, err := qtx.GetUser(ctx, in.UserID)
	if errors.Is(err, pgx.ErrNoRows) {
		return closedAccount{}, ErrNoSession
	}
	if err != nil {
		return closedAccount{}, fmt.Errorf("get user: %w", err)
	}
	if before.PersonID != nil {
		if _, err := qtx.LockPersonForContacts(ctx, *before.PersonID); err != nil {
			return closedAccount{}, fmt.Errorf("lock person: %w", err)
		}
	}
	locked, err := s.lockUnchanged(ctx, tx, qtx, found, in.UserID, session)
	if err != nil {
		return closedAccount{}, err
	}
	if !SamePerson(before.PersonID, locked.PersonID) {
		return closedAccount{}, ErrBusy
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
			closed.inTree = true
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
	var removed string
	switch {
	case closed.inTree && closed.removedContacts:
		removed = "Their place in the family tree stays; their sign-in and contact details were removed"
	case closed.inTree:
		removed = "Their place in the family tree stays; their sign-in was removed"
	default:
		removed = "Their sign-in was removed"
	}
	body := fmt.Sprintf(closedBody, closed.name, removed)
	var wg sync.WaitGroup
	for _, to := range closed.admins {
		wg.Go(func() {
			sendCtx, cancel := context.WithTimeout(ctx, adminMailTimeout)
			defer cancel()
			if err := c.mailer.Send(sendCtx, mail.Message{To: to, Subject: fmt.Sprintf(closedSubject, mail.Shortened(closed.name, maxSubjectName)), Body: body}); err != nil {
				zerolog.Ctx(ctx).Error().Err(err).Msg("tell an admin of a closed account")
			}
		})
	}
	wg.Wait()
}

// SamePerson compares two optional person links.
func SamePerson(a, b *uuid.UUID) bool {
	return (a == nil && b == nil) || (a != nil && b != nil && *a == *b)
}
