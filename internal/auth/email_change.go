package auth

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/rs/zerolog"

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
	wrongPasswordsPerLink = 5
	emailChangeSubject    = "Confirm your new email for the family hub"
	emailChangeBody       = `Bonjou,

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
		return "", err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return "", fmt.Errorf("begin email change: %w", err)
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	qtx := gen.New(tx)
	if err := s.lockUnchanged(ctx, tx, qtx, found, in.UserID, session); err != nil {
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

// Confirmed is what a used email change link did.
type Confirmed struct {
	Email string
	// Someone else is signed in on this browser (a shared computer); they stay signed in.
	OtherLoginHere bool
}

// Confirm uses the link with the login's current password, so whoever got a mistyped link can't take the login.
// Every other link and every session of that login end; someone else signed in on this browser stays signed in.
func (e *EmailChanges) Confirm(ctx context.Context, token, currentPassword, browserSession string) (Confirmed, error) {
	found, err := e.svc.usableToken(ctx, token, purposeEmailChange)
	if err != nil {
		return Confirmed{}, err
	}
	verified, err := e.checkLinkPassword(ctx, found, currentPassword)
	if err != nil {
		return Confirmed{}, BusyIfContended(err)
	}
	done, err := e.svc.confirmEmailChange(ctx, found, verified, browserSession)
	return done, BusyIfContended(err)
}

// checkLinkPassword returns the user as verified, so the change can check under the lock that nothing moved since.
func (e *EmailChanges) checkLinkPassword(ctx context.Context, found gen.GetUsableTokenRow, password string) (gen.GetUserPasswordRow, error) {
	q := gen.New(e.svc.pool)
	tries, err := q.CountWrongPasswordTry(ctx, found.ID)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return gen.GetUserPasswordRow{}, ErrInvalidToken
	case err != nil:
		return gen.GetUserPasswordRow{}, fmt.Errorf("count password try: %w", err)
	case int(tries) > wrongPasswordsPerLink:
		return gen.GetUserPasswordRow{}, e.voidLink(ctx, found)
	}
	verified, err := e.svc.checkCurrentPassword(ctx, found.UserID, password, func(string) error { return nil })
	if errors.Is(err, ErrInvalidCredentials) {
		if int(tries) == wrongPasswordsPerLink {
			return verified, e.voidLink(ctx, found)
		}
		return verified, err
	}
	// Not a wrong password, so not counted.
	if uncountErr := q.UncountPasswordTry(context.WithoutCancel(ctx), found.ID); uncountErr != nil {
		zerolog.Ctx(ctx).Warn().Err(uncountErr).Msg("uncount password try")
	}
	// Disabled or gone since the lookup: the link no longer works.
	if errors.Is(err, ErrNoSession) {
		return verified, ErrInvalidToken
	}
	return verified, err
}

func (e *EmailChanges) voidLink(ctx context.Context, found gen.GetUsableTokenRow) error {
	if err := gen.New(e.svc.pool).DeleteToken(ctx, found.ID); err != nil {
		return fmt.Errorf("void guessed link: %w", err)
	}
	return ErrLinkLocked
}

func (s *Service) confirmEmailChange(ctx context.Context, found gen.GetUsableTokenRow, verified gen.GetUserPasswordRow, browserSession string) (Confirmed, error) {
	// Before the user lock, which it doesn't need. It only decides whether to keep this browser's cookie, so a failed
	// lookup doesn't stop the change.
	otherLoginHere := false
	here, err := NewSessions(s.pool).Authenticate(ctx, browserSession)
	switch {
	case err == nil:
		otherLoginHere = here.UserID != found.UserID
	case !errors.Is(err, ErrNoSession):
		zerolog.Ctx(ctx).Warn().Err(err).Msg("check this browser's session")
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Confirmed{}, fmt.Errorf("begin confirm email: %w", err)
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	qtx := gen.New(tx)
	// A use, disable or email change that committed since the lookup wins.
	locked, err := s.lockUser(ctx, tx, qtx, found.UserID)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return Confirmed{}, ErrInvalidToken
	case err != nil:
		return Confirmed{}, err
	// A password change since the check would also have voided the link; checked here rather than relied on.
	case locked.DisabledAt != nil || locked.Email != found.Email || !samePasswordChangeTime(locked.PasswordChangedAt, verified.PasswordChangedAt):
		return Confirmed{}, ErrInvalidToken
	}
	usable, err := qtx.UseToken(ctx, gen.UseTokenParams{UserID: found.UserID, ID: found.ID})
	switch {
	case err != nil:
		return Confirmed{}, fmt.Errorf("use token: %w", err)
	case !usable:
		return Confirmed{}, ErrInvalidToken
	}
	// Set for every email_change token (auth_tokens_email_change_check).
	if err := qtx.ChangeOwnEmail(ctx, gen.ChangeOwnEmailParams{ID: found.UserID, Email: *found.NewEmail}); err != nil {
		if emailTaken(err) {
			return Confirmed{}, ErrEmailTaken
		}
		return Confirmed{}, fmt.Errorf("change email: %w", err)
	}
	if err := qtx.DeleteUserSessions(ctx, found.UserID); err != nil {
		return Confirmed{}, fmt.Errorf("delete sessions: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return Confirmed{}, fmt.Errorf("commit confirm email: %w", err)
	}
	return Confirmed{Email: *found.NewEmail, OtherLoginHere: otherLoginHere}, nil
}

// The same check as database.IsUniqueViolation, which auth can't import: the database package's tests import auth.
func emailTaken(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505" && pgErr.ConstraintName == "users_email_key"
}
