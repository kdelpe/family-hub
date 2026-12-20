package auth

import (
	"context"
	"fmt"

	"github.com/google/uuid"

	"github.com/kdelpe/family-hub/internal/database/gen"
)

// AddLoginEmailContact copies a signed-up login's address into its person's contacts, hidden (architecture §5.2).
// It takes the contact writes' person lock, so an edit can't write an older row over it; after the login's lock,
// as linking does, and a deadlock with a contact write reads as ErrBusy through BusyIfContended.
func AddLoginEmailContact(ctx context.Context, q *gen.Queries, userID, personID uuid.UUID) error {
	found, err := q.LockPersonForContacts(ctx, personID)
	if err != nil || !found {
		return lockedForContacts(err)
	}
	if err := q.AddLoginEmailContact(ctx, userID); err != nil {
		return fmt.Errorf("add login email contact: %w", err)
	}
	return nil
}

// RenameLoginEmailContact moves the contact still holding a login's old address to its new one, under the same lock.
func RenameLoginEmailContact(ctx context.Context, q *gen.Queries, personID uuid.UUID, oldEmail, newEmail string) error {
	found, err := q.LockPersonForContacts(ctx, personID)
	if err != nil || !found {
		return lockedForContacts(err)
	}
	err = q.RenameLoginEmailContact(ctx, gen.RenameLoginEmailContactParams{PersonID: personID, OldEmail: oldEmail, NewEmail: newEmail})
	if err != nil {
		return fmt.Errorf("rename login email contact: %w", err)
	}
	return nil
}

// A deleted person has no contacts to keep in step, so only a failed lock is an error.
func lockedForContacts(err error) error {
	if err != nil {
		return fmt.Errorf("lock person for contacts: %w", err)
	}
	return nil
}
