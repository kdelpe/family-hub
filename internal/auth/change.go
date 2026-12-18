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
)

type ChangePasswordInput struct {
	UserID uuid.UUID
	// This device's session; it is signed out with the rest.
	SessionToken    string
	CurrentPassword string
	NewPassword     string
}

// ChangePassword needs the current password even with a session, which may be old or stolen (§5).
// It signs out every session, this one and a stolen copy included: they sign in again with the new password.
func (s *Service) ChangePassword(ctx context.Context, in ChangePasswordInput) error {
	return s.withCurrentPassword(ctx, in.UserID, in.SessionToken, func(session gen.SessionActiveParams) error {
		return s.changePassword(ctx, in, session)
	})
}

// withCurrentPassword runs a change that needs the current password, limiting wrong guesses per session.
func (s *Service) withCurrentPassword(ctx context.Context, userID uuid.UUID, sessionToken string, change func(gen.SessionActiveParams) error) error {
	idHash := sessionHash(sessionToken)
	if idHash == nil {
		return ErrNoSession
	}
	// Per session, not per user: a stolen cookie's guesses mustn't lock the owner out of the fix.
	key := string(idHash)
	// Taken before the slow verify, so parallel guesses can't all pass an unspent limit.
	if ok, wait := s.failuresBySession.Take(key); !ok {
		return &RateLimitedError{RetryAfter: wait}
	}
	session := gen.SessionActiveParams{IDHash: idHash, UserID: userID, IdleTimeout: sessionIdleTimeout}
	err := BusyIfContended(change(session))
	if errors.Is(err, ErrInvalidCredentials) {
		// Serialize with resets and logout before deciding this was only a wrong password.
		if checkErr := s.currentSessionAfterFailedVerify(ctx, userID, session); checkErr != nil {
			err = BusyIfContended(checkErr)
		}
	}
	if !errors.Is(err, ErrInvalidCredentials) {
		s.failuresBySession.Refund(key)
	}
	// A reset, email change or disable won the lock; each signs this session out too.
	if errors.Is(err, errCredentialsChanged) {
		err = ErrNoSession
	}
	return err
}

func (s *Service) currentSessionAfterFailedVerify(ctx context.Context, userID uuid.UUID, session gen.SessionActiveParams) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin failed password check: %w", err)
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	qtx := gen.New(tx)

	found, err := qtx.GetUserPassword(ctx, userID)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return ErrNoSession
	case err != nil:
		return fmt.Errorf("find user after failed password check: %w", err)
	}
	locked, err := s.lockUser(ctx, tx, qtx, userID)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return ErrNoSession
	case err != nil:
		return err
	case locked.DisabledAt != nil || locked.Email != found.Email || !samePasswordChangeTime(locked.PasswordChangedAt, found.PasswordChangedAt):
		return ErrNoSession
	}
	if err := activeOrNoSession(qtx.LockActiveSession(ctx, gen.LockActiveSessionParams(session))); err != nil {
		return err
	}
	if err := activeOrNoSession(qtx.SessionActive(ctx, session)); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit failed password check: %w", err)
	}
	return nil
}

func samePasswordChangeTime(a, b *time.Time) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return a.Equal(*b)
}

// checkCurrentPassword finds the user and verifies their password; check refuses bad input first, before any hashing.
// q is the caller's transaction when it holds one, so a check never needs a second connection.
func (s *Service) checkCurrentPassword(ctx context.Context, q *gen.Queries, userID uuid.UUID, password string, check func(email string) error) (gen.GetUserPasswordRow, error) {
	found, err := q.GetUserPassword(ctx, userID)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return found, ErrNoSession
	case err != nil:
		return found, fmt.Errorf("find user: %w", err)
	case found.DisabledAt != nil:
		return found, ErrNoSession
	}
	if err := check(found.Email); err != nil {
		return found, err
	}
	if found.PasswordHash == nil || found.PasswordChangedAt == nil {
		// Refused like a wrong password, so the answer never shows the account has none.
		return found, s.refuse(ctx, password)
	}
	ok, _, err := s.hasher.Verify(ctx, *found.PasswordHash, password)
	switch {
	case errors.Is(err, errMalformedHash):
		zerolog.Ctx(ctx).Warn().Stringer("user_id", userID).Msg("stored password hash is malformed")
		return found, ErrInvalidCredentials
	case err != nil:
		return found, err
	case !ok:
		return found, ErrInvalidCredentials
	}
	return found, nil
}

// lockUnchanged locks the user and checks nothing changed since found was read and the session is still live.
func (s *Service) lockUnchanged(ctx context.Context, tx pgx.Tx, qtx *gen.Queries, found gen.GetUserPasswordRow, userID uuid.UUID, session gen.SessionActiveParams) (gen.LockUserRow, error) {
	// A reset, email change or disable that committed since the verify wins.
	locked, err := s.lockUser(ctx, tx, qtx, userID)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return locked, ErrNoSession
	case err != nil:
		return locked, err
	case locked.DisabledAt != nil:
		return locked, ErrNoSession
	case locked.Email != found.Email || locked.PasswordChangedAt == nil || !locked.PasswordChangedAt.Equal(*found.PasswordChangedAt):
		return locked, errCredentialsChanged
	}
	// Signed out or expired since the session gate.
	if err := activeOrNoSession(qtx.LockActiveSession(ctx, gen.LockActiveSessionParams(session))); err != nil {
		return locked, err
	}
	return locked, activeOrNoSession(qtx.SessionActive(ctx, session))
}

func (s *Service) changePassword(ctx context.Context, in ChangePasswordInput, session gen.SessionActiveParams) error {
	// Before any hashing, so a refused new password costs nothing.
	found, err := s.checkCurrentPassword(ctx, gen.New(s.pool), in.UserID, in.CurrentPassword, func(email string) error {
		return CheckNewPassword(in.NewPassword, email)
	})
	if err != nil {
		return err
	}
	hash, err := s.hasher.Hash(ctx, in.NewPassword)
	if err != nil {
		return err
	}

	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin change password: %w", err)
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	qtx := gen.New(tx)
	if _, err := s.lockUnchanged(ctx, tx, qtx, found, in.UserID, session); err != nil {
		return err
	}
	if err := qtx.SetPassword(ctx, gen.SetPasswordParams{ID: in.UserID, PasswordHash: hash}); err != nil {
		return fmt.Errorf("set password: %w", err)
	}
	if err := qtx.DeleteUserTokens(ctx, in.UserID); err != nil {
		return fmt.Errorf("delete tokens: %w", err)
	}
	if err := qtx.DeleteUserSessions(ctx, in.UserID); err != nil {
		return fmt.Errorf("delete sessions: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit change password: %w", err)
	}
	return nil
}

func activeOrNoSession(active bool, err error) error {
	switch {
	case err != nil:
		return fmt.Errorf("check session: %w", err)
	case !active:
		return ErrNoSession
	}
	return nil
}
