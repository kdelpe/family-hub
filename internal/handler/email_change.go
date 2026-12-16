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
	Confirm(ctx context.Context, token, currentPassword string) (string, error)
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
	email, err := e.svc.Confirm(r.Context(), req.Token, req.CurrentPassword)
	switch {
	case err == nil:
		// The cookie is left alone: that login's sessions are already gone server-side, and clearing it here could erase
		// a session another tab signed in with while this was pending.
		httpx.JSON(w, http.StatusOK, confirmEmailResponse{Email: email})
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
