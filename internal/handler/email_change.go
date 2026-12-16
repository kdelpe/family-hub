package handler

import (
	"context"
	"errors"
	"net/http"

	"github.com/rs/zerolog"

	"github.com/kdelpe/family-hub/internal/auth"
	"github.com/kdelpe/family-hub/internal/httpx"
)

type EmailChanger interface {
	Request(ctx context.Context, in auth.ChangeEmailInput) error
	Confirm(ctx context.Context, token, currentPassword, browserSession string) (auth.Confirmed, error)
}

// EmailChange serves /api/auth/email/change (signed in) and /api/auth/email/confirm (the emailed link).
type EmailChange struct {
	svc    EmailChanger
	cookie SessionCookie
}

func NewEmailChange(svc EmailChanger, cookie SessionCookie) *EmailChange {
	return &EmailChange{svc: svc, cookie: cookie}
}

type changeEmailRequest struct {
	CurrentPassword string `json:"current_password"`
	NewEmail        string `json:"new_email"`
}

type confirmEmailRequest struct {
	Token           string `json:"token"`
	CurrentPassword string `json:"current_password"`
}

type confirmEmailResponse struct {
	Email string `json:"email"`
	// Someone else is signed in on this browser: they stay signed in, and the cookie is kept.
	OtherLoginHere bool `json:"other_login_here"`
}

// Request answers 202: the email changes only once the link sent to the new address is opened.
func (e *EmailChange) Request(w http.ResponseWriter, r *http.Request) {
	session, ok := CurrentSession(r.Context())
	if !ok {
		internalError(w, r, errors.New("no session in context"), "change email mounted without RequireSession")
		return
	}
	var req changeEmailRequest
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	in := auth.ChangeEmailInput{
		UserID: session.UserID, SessionToken: e.cookie.token(r), CurrentPassword: req.CurrentPassword, NewEmail: req.NewEmail,
	}
	err := e.svc.Request(r.Context(), in)
	var limited *auth.RateLimitedError
	switch {
	case err == nil:
		w.WriteHeader(http.StatusAccepted)
	case errors.Is(err, auth.ErrEmailNotSent):
		// Logged even if the page has gone: the send outlives it, and an outage must show.
		zerolog.Ctx(r.Context()).Error().Err(err).Msg("send email change link")
		if !clientGone(r) {
			httpx.Error(w, http.StatusBadGateway, "mail_failed", "the email couldn't be sent; try again")
		}
	case clientGone(r):
	case errors.As(err, &limited):
		httpx.TooManyRequests(w, limited.RetryAfter)
	case errors.Is(err, auth.ErrInvalidCredentials):
		wrongPassword(w)
	case errors.Is(err, auth.ErrInvalidEmail):
		httpx.Error(w, http.StatusBadRequest, "invalid_email", err.Error())
	case errors.Is(err, auth.ErrSameEmail):
		httpx.Error(w, http.StatusBadRequest, "same_email", err.Error())
	case errors.Is(err, auth.ErrEmailTaken):
		httpx.Error(w, http.StatusConflict, "email_taken", err.Error())
	case errors.Is(err, auth.ErrNoSession):
		unauthorized(w)
	case errors.Is(err, auth.ErrBusy):
		busy(w)
	default:
		internalError(w, r, err, "request email change")
	}
}

// Confirm is POST from the link's page, never GET: mail scanners open every link in an email.
func (e *EmailChange) Confirm(w http.ResponseWriter, r *http.Request) {
	var req confirmEmailRequest
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	done, err := e.svc.Confirm(r.Context(), req.Token, req.CurrentPassword, e.cookie.token(r))
	switch {
	case err == nil:
		if !done.OtherLoginHere {
			e.cookie.clear(w)
		}
		httpx.JSON(w, http.StatusOK, confirmEmailResponse{Email: done.Email, OtherLoginHere: done.OtherLoginHere})
	case clientGone(r):
	case errors.Is(err, auth.ErrInvalidToken):
		invalidToken(w)
	case errors.Is(err, auth.ErrInvalidCredentials):
		wrongPassword(w)
	case errors.Is(err, auth.ErrLinkLocked):
		httpx.Error(w, http.StatusBadRequest, "link_locked", "too many wrong passwords; this link no longer works, ask for a new one")
	case errors.Is(err, auth.ErrEmailTaken):
		httpx.Error(w, http.StatusConflict, "email_taken", err.Error())
	case errors.Is(err, auth.ErrBusy):
		busy(w)
	default:
		internalError(w, r, err, "confirm email change")
	}
}
