package auth

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"

	"github.com/kdelpe/family-hub/internal/database/gen"
)

// Serializes every change that could leave no admin who can sign in (Members & invites, closing).
const lastAdminLockKey = 7_004_001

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
