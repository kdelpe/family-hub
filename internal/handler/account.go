package handler

import (
	"context"
	"errors"
	"net/http"

	"github.com/kdelpe/family-hub/internal/auth"
	"github.com/kdelpe/family-hub/internal/httpx"
)

type AccountCloser interface {
	Close(ctx context.Context, in auth.CloseAccountInput) error
}

// Account serves /api/auth/account/close: someone closing their own login; their place in the tree stays.
type Account struct {
	svc    AccountCloser
	cookie SessionCookie
}

func NewAccount(svc AccountCloser, cookie SessionCookie) *Account {
	return &Account{svc: svc, cookie: cookie}
}

type closeAccountRequest struct {
	CurrentPassword string `json:"current_password"`
	RemoveContacts  bool   `json:"remove_contacts"`
}

// Close answers 204 and leaves the cookie, as email confirmation does: its session is gone already, and the admin
// emails sent before the answer leave time for another tab to sign someone in, whose new cookie this mustn't clear.
func (a *Account) Close(w http.ResponseWriter, r *http.Request) {
	session, ok := CurrentSession(r.Context())
	if !ok {
		internalError(w, r, errors.New("no session in context"), "close account mounted without RequireSession")
		return
	}
	var req closeAccountRequest
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	err := a.svc.Close(r.Context(), auth.CloseAccountInput{
		UserID: session.UserID, SessionToken: a.cookie.token(r), CurrentPassword: req.CurrentPassword, RemoveContacts: req.RemoveContacts,
	})
	var limited *auth.RateLimitedError
	switch {
	case err == nil:
		w.WriteHeader(http.StatusNoContent)
	case clientGone(r):
	case errors.As(err, &limited):
		httpx.TooManyRequests(w, limited.RetryAfter)
	case errors.Is(err, auth.ErrInvalidCredentials):
		wrongPassword(w)
	case errors.Is(err, auth.ErrLastAdmin):
		httpx.Error(w, http.StatusConflict, "last_admin", "make someone else an admin before closing your account")
	case errors.Is(err, auth.ErrNoSession):
		unauthorized(w)
	case errors.Is(err, auth.ErrBusy):
		busy(w)
	default:
		internalError(w, r, err, "close account")
	}
}
