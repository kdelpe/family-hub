package auth

import (
	"context"
	"errors"
	"fmt"
	"sync"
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
	// Sent links per login, so the form can't send mail to address after address.
	emailChangesPerUser = 5
	// Sends tried per login, failed ones too: a send can fail after the mail went out, so these are never given back.
	emailChangeTriesPerUser   = 10
	emailChangesPerUserWindow = time.Hour
	// Password tries per confirm link, then it's void: whoever got a mistyped link can't guess for long.
	wrongPasswordsPerLink  = 5
	countWrongPasswordWait = 5 * time.Second
	emailChangeSubject     = "Confirm your new email for the family hub"
	emailChangeBody        = `Bonjou,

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
	ErrLinkLocked   = errors.New("too many wrong passwords on this link")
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
	svc          *Service
	mailer       mail.Mailer
	baseURL      string
	perUser      *ratelimit.Limiter
	triesPerUser *ratelimit.Limiter
	// Links with a password check running: one at a time each, so guesses at once can't pass five (one instance).
	checking sync.Map
}

func NewEmailChanges(svc *Service, mailer mail.Mailer, baseURL string) *EmailChanges {
	return &EmailChanges{
		svc: svc, mailer: mailer, baseURL: baseURL,
		perUser:      ratelimit.New(emailChangesPerUser, emailChangesPerUserWindow),
		triesPerUser: ratelimit.New(emailChangeTriesPerUser, emailChangesPerUserWindow),
	}
}

// Request checks the password and mails a confirmation link to the new address; nothing changes until it's used.
// It voids any older link: the newest request is the latest choice.
func (e *EmailChanges) Request(ctx context.Context, in ChangeEmailInput) error {
	newEmail := NormalizeEmail(in.NewEmail)
	key := in.UserID.String()
	if ok, wait := e.triesPerUser.Take(key); !ok {
		return &RateLimitedError{RetryAfter: wait}
	}
	if ok, wait := e.perUser.Take(key); !ok {
		e.triesPerUser.Refund(key)
		return &RateLimitedError{RetryAfter: wait}
	}
	var token string
	err := e.svc.withCurrentPassword(ctx, in.UserID, in.SessionToken, func(session gen.SessionActiveParams) error {
		var err error
		token, err = e.svc.requestEmailChange(ctx, in, newEmail, session)
		return err
	})
	if err != nil {
		// A taken address still counts, so the answer can't be used to test address after address.
		if !errors.Is(err, ErrEmailTaken) {
			e.perUser.Refund(key)
			e.triesPerUser.Refund(key)
		}
		return err
	}
	body := fmt.Sprintf(emailChangeBody, e.baseURL+ConfirmEmailPath+token, int(EmailChangeLifetime.Hours()))
	// Not cut short by the person leaving the page: the link is already stored.
	ctx = context.WithoutCancel(ctx)
	if err := e.mailer.Send(ctx, mail.Message{To: newEmail, Subject: emailChangeSubject, Body: body}); err != nil {
		// Most likely nothing went out, so no sent link is counted (the tries cap still is). The link stays, in case the
		// mail arrived after all.
		e.perUser.Refund(key)
		return fmt.Errorf("%w: %w", ErrEmailNotSent, err)
	}
	return nil
}

func (s *Service) requestEmailChange(ctx context.Context, in ChangeEmailInput, newEmail string, session gen.SessionActiveParams) (string, error) {
	found, err := s.checkCurrentPassword(ctx, gen.New(s.pool), in.UserID, in.CurrentPassword, func(email string) error {
		switch {
		case !ValidEmail(newEmail):
			return ErrInvalidEmail
		case newEmail == email:
			return ErrSameEmail
		}
		return nil
	})
	if err != nil {
		return "", err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return "", fmt.Errorf("begin email change: %w", err)
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	qtx := gen.New(tx)
	if _, err := s.lockUnchanged(ctx, tx, qtx, found, in.UserID, session); err != nil {
		return "", err
	}
	taken, err := qtx.EmailTaken(ctx, newEmail)
	switch {
	case err != nil:
		return "", fmt.Errorf("check email: %w", err)
	case taken:
		return "", ErrEmailTaken
	}
	raw, token, err := newToken()
	if err != nil {
		return "", fmt.Errorf("generate email change token: %w", err)
	}
	hash := hashToken(raw)
	if err := qtx.CreateEmailChangeToken(ctx, gen.CreateEmailChangeTokenParams{
		UserID: in.UserID, TokenHash: hash, Lifetime: EmailChangeLifetime, NewEmail: &newEmail,
	}); err != nil {
		return "", fmt.Errorf("create email change token: %w", err)
	}
	// Under the user lock taken above, so overlapping requests leave exactly the last one.
	if err := qtx.DeleteOtherEmailChanges(ctx, gen.DeleteOtherEmailChangesParams{UserID: in.UserID, KeepHash: hash}); err != nil {
		return "", fmt.Errorf("delete older email change links: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return "", fmt.Errorf("commit email change: %w", err)
	}
	return token, nil
}

// Confirm uses the link with the login's current password, so whoever got a mistyped link can't take the login.
// Every other link and every session of that login end; it returns the new email.
func (e *EmailChanges) Confirm(ctx context.Context, token, currentPassword string) (string, error) {
	found, err := e.svc.usableToken(ctx, token, purposeEmailChange)
	if err != nil {
		return "", err
	}
	if _, running := e.checking.LoadOrStore(found.ID, struct{}{}); running {
		return "", ErrBusy
	}
	defer e.checking.Delete(found.ID)
	verified, err := e.checkLinkPassword(ctx, found, currentPassword)
	if err != nil {
		return "", BusyIfContended(err)
	}
	email, err := e.svc.confirmEmailChange(ctx, found, verified)
	return email, BusyIfContended(err)
}

// checkLinkPassword returns the user as verified, so the change can check under the lock that nothing moved since.
// No lock or connection is held through the hash.
func (e *EmailChanges) checkLinkPassword(ctx context.Context, found gen.GetUsableTokenRow, password string) (gen.GetUserPasswordRow, error) {
	q := gen.New(e.svc.pool)
	verified, err := e.svc.checkCurrentPassword(ctx, q, found.UserID, password, func(string) error { return nil })
	switch {
	case errors.Is(err, ErrNoSession):
		// Disabled or gone since the lookup: the link no longer works.
		return verified, ErrInvalidToken
	case !errors.Is(err, ErrInvalidCredentials):
		return verified, err
	}
	err = e.countWrongPassword(ctx, found)
	// Its own deadline (the request's is dropped) can pass before the lock timeout: still a retryable busy.
	if errors.Is(err, context.DeadlineExceeded) {
		return verified, ErrBusy
	}
	return verified, err
}

// countWrongPassword counts one wrong guess and, at the fifth, voids the link in the same short transaction. It outlives
// a disconnect, within its own limit, so a checked guess always counts.
func (e *EmailChanges) countWrongPassword(ctx context.Context, found gen.GetUsableTokenRow) error {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), countWrongPasswordWait)
	defer cancel()
	tx, err := e.svc.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin count wrong password: %w", err)
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if err := e.svc.setLockTimeout(ctx, tx); err != nil {
		return err
	}
	qtx := gen.New(tx)
	wrong, err := qtx.CountWrongPassword(ctx, gen.CountWrongPasswordParams{ID: found.ID, MaxWrong: wrongPasswordsPerLink})
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		// Already void: voided by another guess, used or replaced meanwhile.
		return ErrInvalidToken
	case err != nil:
		return fmt.Errorf("count wrong password: %w", err)
	}
	refusal := ErrInvalidCredentials
	if int(wrong) >= wrongPasswordsPerLink {
		if err := qtx.DeleteToken(ctx, found.ID); err != nil {
			return fmt.Errorf("void guessed link: %w", err)
		}
		refusal = ErrLinkLocked
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit wrong password: %w", err)
	}
	return refusal
}

func (s *Service) confirmEmailChange(ctx context.Context, found gen.GetUsableTokenRow, verified gen.GetUserPasswordRow) (string, error) {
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
	// A password change since the check would also have voided the link; checked here rather than relied on.
	case locked.DisabledAt != nil || locked.Email != found.Email || !samePasswordChangeTime(locked.PasswordChangedAt, verified.PasswordChangedAt):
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
	if locked.PersonID != nil {
		err := qtx.RenameLoginEmailContact(ctx, gen.RenameLoginEmailContactParams{PersonID: *locked.PersonID, OldEmail: locked.Email, NewEmail: *found.NewEmail})
		if err != nil {
			return "", fmt.Errorf("rename login email contact: %w", err)
		}
	}
	if err := qtx.DeleteUserSessions(ctx, found.UserID); err != nil {
		return "", fmt.Errorf("delete sessions: %w", err)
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
