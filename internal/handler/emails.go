package handler

import (
	"context"
	"errors"
	"net/http"

	"github.com/google/uuid"

	"github.com/kdelpe/family-hub/internal/httpx"
	"github.com/kdelpe/family-hub/internal/reminder"
)

type EmailService interface {
	Get(ctx context.Context, userID uuid.UUID) (reminder.Setting, error)
	Set(ctx context.Context, userID uuid.UUID, on bool) (reminder.Setting, error)
	Stop(ctx context.Context, token uuid.UUID) error
	SetTimeZone(ctx context.Context, userID uuid.UUID, name string) error
}

// Emails serves /api/me/emails (the reminder email switch on My profile), /api/me/time-zone (when it's sent) and
// /api/emails/stop (its stop link).
type Emails struct {
	svc EmailService
}

func NewEmails(svc EmailService) *Emails {
	return &Emails{svc: svc}
}

type emailsResponse struct {
	Email          string `json:"email"`
	ReminderEmails bool   `json:"reminder_emails"`
}

type emailsRequest struct {
	ReminderEmails *bool `json:"reminder_emails"`
}

type timeZoneRequest struct {
	TimeZone string `json:"time_zone"`
}

type stopRequest struct {
	Token string `json:"token"`
}

func (e *Emails) Get(w http.ResponseWriter, r *http.Request) {
	userID, ok := currentUserID(w, r)
	if !ok {
		return
	}
	setting, err := e.svc.Get(r.Context(), userID)
	e.answer(w, r, setting, err, "get reminder setting")
}

func (e *Emails) Update(w http.ResponseWriter, r *http.Request) {
	userID, ok := currentUserID(w, r)
	if !ok {
		return
	}
	var req emailsRequest
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	if req.ReminderEmails == nil {
		httpx.Error(w, http.StatusBadRequest, "validation_error", "reminder_emails is required")
		return
	}
	setting, err := e.svc.Set(r.Context(), userID, *req.ReminderEmails)
	e.answer(w, r, setting, err, "set reminder setting")
}

// SetTimeZone saves the zone the web app reports on each visit, so the reminder email comes at 8 am there.
func (e *Emails) SetTimeZone(w http.ResponseWriter, r *http.Request) {
	userID, ok := currentUserID(w, r)
	if !ok {
		return
	}
	var req timeZoneRequest
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	err := e.svc.SetTimeZone(r.Context(), userID, req.TimeZone)
	switch {
	case clientGone(r):
	case errors.Is(err, reminder.ErrBadTimeZone):
		httpx.Error(w, http.StatusBadRequest, "validation_error", err.Error())
	case errors.Is(err, reminder.ErrNoUser):
		unauthorized(w)
	case err != nil:
		internalError(w, r, err, "set time zone")
	default:
		w.WriteHeader(http.StatusNoContent)
	}
}

// Stop is POST, never GET: mail scanners open every link in an email, and must not turn it off for the reader.
func (e *Emails) Stop(w http.ResponseWriter, r *http.Request) {
	var req stopRequest
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	token, err := uuid.Parse(req.Token)
	if err != nil {
		stopLinkInvalid(w)
		return
	}
	err = e.svc.Stop(r.Context(), token)
	switch {
	case clientGone(r):
	case errors.Is(err, reminder.ErrUnknownToken):
		stopLinkInvalid(w)
	case err != nil:
		internalError(w, r, err, "stop reminder emails")
	default:
		w.WriteHeader(http.StatusNoContent)
	}
}

func (e *Emails) answer(w http.ResponseWriter, r *http.Request, setting reminder.Setting, err error, msg string) {
	switch {
	case clientGone(r):
	case errors.Is(err, reminder.ErrNoUser):
		unauthorized(w)
	case err != nil:
		internalError(w, r, err, msg)
	default:
		httpx.JSON(w, http.StatusOK, emailsResponse{Email: setting.Email, ReminderEmails: setting.On})
	}
}

func stopLinkInvalid(w http.ResponseWriter) {
	httpx.Error(w, http.StatusNotFound, "not_found", "this stop link isn't valid")
}
