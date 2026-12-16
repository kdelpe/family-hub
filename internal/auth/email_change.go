package auth

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/kdelpe/family-hub/internal/database/gen"
	"github.com/kdelpe/family-hub/internal/mail"
	"github.com/kdelpe/family-hub/internal/ratelimit"
)

const (
	EmailChangeLifetime = 24 * time.Hour
	ConfirmEmailPath    = "/auth/confirm-email#t="
	purposeEmailChange  = "email_change"
	// Successful requests per login, so the form can't send mail to address after address.
	emailChangesPerUser       = 5
	emailChangesPerUserWindow = time.Hour
	emailChangeCleanupWait    = 5 * time.Second
	emailChangeSubject        = "Confirm your new email for the family hub"
	emailChangeBody           = `Bonjou,

Someone signed in to the family hub asked to use this address to sign in from now on. To confirm, open this link:
%s

It works for %d hours. If you didn't ask, ignore this email: nothing changes.
`
)

var (
	ErrInvalidEmail = errors.New("not a valid email address")
	ErrSameEmail    = errors.New("that's already your email")
	ErrEmailTaken   = errors.New("another login uses that email")
	ErrEmailNotSent = errors.New("the confirmation email couldn't be sent")
)

type ChangeEmailInput struct {
	UserID uuid.UUID
	// This device's session: it must still be live, as for a password change.
	SessionToken    string
	CurrentPassword string
	NewEmail        string
}

// EmailChanges lets people change their own sign-in email: the current password, then a link to the new address (§5).
type EmailChanges struct {
	svc     *Service
	mailer  mail.Mailer
	baseURL string
	perUser *ratelimit.Limiter
	// How long the older links' cleanup may wait, after the send.
	cleanupWait time.Duration
}

func NewEmailChanges(svc *Service, mailer mail.Mailer, baseURL string) *EmailChanges {
	return &EmailChanges{svc: svc, mailer: mailer, baseURL: baseURL, perUser: ratelimit.New(emailChangesPerUser, emailChangesPerUserWindow), cleanupWait: emailChangeCleanupWait}
}

// Request checks the password and mails a confirmation link to the new address; nothing changes until it's used.
// A newer request voids the older link once its own is sent.
func (e *EmailChanges) Request(ctx context.Context, in ChangeEmailInput) error {
	newEmail := NormalizeEmail(in.NewEmail)
	key := in.UserID.String()
	if ok, wait := e.perUser.Take(key); !ok {
		return &RateLimitedError{RetryAfter: wait}
	}
	var token string
	var tokenHash []byte
	err := e.svc.withCurrentPassword(ctx, in.UserID, in.SessionToken, func(session gen.SessionActiveParams) error {
		var err error
		token, tokenHash, err = e.svc.requestEmailChange(ctx, in, newEmail, session)
		return err
	})
	// A taken address still counts, so the answer can't be used to test address after address.
	if err != nil && !errors.Is(err, ErrEmailTaken) {
		e.perUser.Refund(key)
	}
	if err != nil {
		return err
	}
	body := fmt.Sprintf(emailChangeBody, e.baseURL+ConfirmEmailPath+token, int(EmailChangeLifetime.Hours()))
	// Not cut short by the person leaving the page: the link is already stored.
	ctx = context.WithoutCancel(ctx)
	if err := e.mailer.Send(ctx, mail.Message{To: newEmail, Subject: emailChangeSubject, Body: body}); err != nil {
		return fmt.Errorf("%w: %w", ErrEmailNotSent, err)
	}
	// Bounded on its own: the send's context can no longer be canceled.
	cleanupCtx, cancel := context.WithTimeout(ctx, e.cleanupWait)
	defer cancel()
	// Not best effort: an older link left working could still switch to the old choice and void this one.
	err = gen.New(e.svc.pool).DeleteOlderEmailChanges(cleanupCtx, gen.DeleteOlderEmailChangesParams{UserID: in.UserID, KeepHash: tokenHash})
	switch {
	case errors.Is(err, context.DeadlineExceeded):
		return ErrBusy
	case err != nil:
		return BusyIfContended(fmt.Errorf("delete older email change links: %w", err))
	}
	return nil
}

func (s *Service) requestEmailChange(ctx context.Context, in ChangeEmailInput, newEmail string, session gen.SessionActiveParams) (string, []byte, error) {
	found, err := s.checkCurrentPassword(ctx, in.UserID, in.CurrentPassword, func(email string) error {
		switch {
		case !ValidEmail(newEmail):
			return ErrInvalidEmail
		case newEmail == email:
			return ErrSameEmail
		}
		return nil
	})
	if err != nil {
		return "", nil, err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return "", nil, fmt.Errorf("begin email change: %w", err)
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	qtx := gen.New(tx)
	if err := s.lockUnchanged(ctx, tx, qtx, found, in.UserID, session); err != nil {
		return "", nil, err
	}
	taken, err := qtx.EmailTaken(ctx, newEmail)
	switch {
	case err != nil:
		return "", nil, fmt.Errorf("check email: %w", err)
	case taken:
		return "", nil, ErrEmailTaken
	}
	raw, token, err := newToken()
	if err != nil {
		return "", nil, fmt.Errorf("generate email change token: %w", err)
	}
	hash := hashToken(raw)
	if err := qtx.CreateEmailChangeToken(ctx, gen.CreateEmailChangeTokenParams{
		UserID: in.UserID, TokenHash: hash, Lifetime: EmailChangeLifetime, NewEmail: &newEmail,
	}); err != nil {
		return "", nil, fmt.Errorf("create email change token: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return "", nil, fmt.Errorf("commit email change: %w", err)
	}
	return token, hash, nil
}

// Confirm uses the link: the email changes, every other link is void and every session ends, this
// browser's too, so they sign in next with the new email. It returns the new email.
func (e *EmailChanges) Confirm(ctx context.Context, token, replacesToken string) (string, error) {
	email, err := e.svc.confirmEmailChange(ctx, token, replacesToken)
	return email, BusyIfContended(err)
}

func (s *Service) confirmEmailChange(ctx context.Context, token, replacesToken string) (string, error) {
	found, err := s.usableToken(ctx, token, purposeEmailChange)
	if err != nil {
		return "", err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return "", fmt.Errorf("begin confirm email: %w", err)
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	qtx := gen.New(tx)
	// A use, disable or email change that committed since the lookup wins.
	locked, err := s.lockUser(ctx, tx, qtx, found.UserID)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return "", ErrInvalidToken
	case err != nil:
		return "", err
	case locked.DisabledAt != nil || locked.Email != found.Email:
		return "", ErrInvalidToken
	}
	usable, err := qtx.UseToken(ctx, gen.UseTokenParams{UserID: found.UserID, ID: found.ID})
	switch {
	case err != nil:
		return "", fmt.Errorf("use token: %w", err)
	case !usable:
		return "", ErrInvalidToken
	}
	// Set for every email_change token (auth_tokens_email_change_check).
	if err := qtx.ChangeOwnEmail(ctx, gen.ChangeOwnEmailParams{ID: found.UserID, Email: *found.NewEmail}); err != nil {
		if emailTaken(err) {
			return "", ErrEmailTaken
		}
		return "", fmt.Errorf("change email: %w", err)
	}
	if err := qtx.DeleteUserSessions(ctx, found.UserID); err != nil {
		return "", fmt.Errorf("delete sessions: %w", err)
	}
	if err := NewSessions(tx).Delete(ctx, replacesToken); err != nil {
		return "", err
	}
	if err := tx.Commit(ctx); err != nil {
		return "", fmt.Errorf("commit confirm email: %w", err)
	}
	return *found.NewEmail, nil
}

// The same check as database.IsUniqueViolation, which auth can't import: the database package's tests import auth.
func emailTaken(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505" && pgErr.ConstraintName == "users_email_key"
}
