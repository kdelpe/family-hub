package handler_test

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/mock"

	"github.com/kdelpe/family-hub/internal/auth"
	"github.com/kdelpe/family-hub/internal/handler"
	"github.com/kdelpe/family-hub/internal/handler/mocks"
	"github.com/kdelpe/family-hub/internal/reminder"
)

const onBody = `{"email":"test@example.com","reminder_emails":true}`

func TestEmailsGet(t *testing.T) {
	tests := []struct {
		name       string
		err        error
		wantStatus int
		wantBody   string
	}{
		{name: "the switch and the address", wantStatus: http.StatusOK, wantBody: onBody},
		{name: "a login disabled since signing in", err: reminder.ErrNoUser, wantStatus: http.StatusUnauthorized, wantBody: `{"error":{"code":"unauthorized","message":"sign in required"}}`},
		{name: "database error", err: errors.New("db down"), wantStatus: http.StatusInternalServerError, wantBody: internalBody},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			svc := mocks.NewEmailService(t)
			svc.EXPECT().Get(mock.Anything, testUser.ID).Return(reminder.Setting{Email: "test@example.com", On: true}, tt.err)
			req := httptest.NewRequest(http.MethodGet, "/api/me/emails", nil)

			rec := serveAs(t, auth.RoleMember, handler.NewEmails(svc).Get, req)

			assertBody(t, rec, tt.wantStatus, tt.wantBody)
		})
	}
}

func TestEmailsUpdate(t *testing.T) {
	tests := []struct {
		name       string
		body       string
		wantOn     *bool
		setErr     error
		wantStatus int
		wantBody   string
	}{
		{name: "turned off", body: `{"reminder_emails":false}`, wantOn: new(false), wantStatus: http.StatusOK, wantBody: `{"email":"test@example.com","reminder_emails":false}`},
		{name: "turned on", body: `{"reminder_emails":true}`, wantOn: new(true), wantStatus: http.StatusOK, wantBody: onBody},
		{name: "a login disabled since signing in", body: `{"reminder_emails":true}`, wantOn: new(true), setErr: reminder.ErrNoUser, wantStatus: http.StatusUnauthorized, wantBody: `{"error":{"code":"unauthorized","message":"sign in required"}}`},
		{name: "database error", body: `{"reminder_emails":true}`, wantOn: new(true), setErr: errors.New("db down"), wantStatus: http.StatusInternalServerError, wantBody: internalBody},
		{name: "a missing choice", body: `{}`, wantStatus: http.StatusBadRequest, wantBody: `{"error":{"code":"validation_error","message":"reminder_emails is required"}}`},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			svc := mocks.NewEmailService(t)
			if tt.wantOn != nil {
				svc.EXPECT().Set(mock.Anything, testUser.ID, *tt.wantOn).Return(reminder.Setting{Email: "test@example.com", On: *tt.wantOn}, tt.setErr)
			}
			req := httptest.NewRequest(http.MethodPatch, "/api/me/emails", strings.NewReader(tt.body))
			req.Header.Set("Content-Type", "application/json")

			rec := serveAs(t, auth.RoleMember, handler.NewEmails(svc).Update, req)

			assertBody(t, rec, tt.wantStatus, tt.wantBody)
		})
	}
}

func TestEmailsStop(t *testing.T) {
	token := uuid.MustParse("0198a3c4-0000-4000-8000-000000000001")
	notFound := `{"error":{"code":"not_found","message":"this stop link isn't valid"}}`
	tests := []struct {
		name       string
		body       string
		stopErr    error
		callsStop  bool
		wantStatus int
		wantBody   string
	}{
		{name: "turned off", body: `{"token":"` + token.String() + `"}`, callsStop: true, wantStatus: http.StatusNoContent},
		{name: "an unknown link", body: `{"token":"` + token.String() + `"}`, callsStop: true, stopErr: reminder.ErrUnknownToken, wantStatus: http.StatusNotFound, wantBody: notFound},
		{name: "a mangled link", body: `{"token":"not-a-token"}`, wantStatus: http.StatusNotFound, wantBody: notFound},
		{name: "database error", body: `{"token":"` + token.String() + `"}`, callsStop: true, stopErr: errors.New("db down"), wantStatus: http.StatusInternalServerError, wantBody: internalBody},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			svc := mocks.NewEmailService(t)
			if tt.callsStop {
				svc.EXPECT().Stop(mock.Anything, token).Return(tt.stopErr)
			}
			req := httptest.NewRequest(http.MethodPost, "/api/emails/stop", strings.NewReader(tt.body))
			req.Header.Set("Content-Type", "application/json")

			rec := serveAs(t, "", handler.NewEmails(svc).Stop, req)

			assertBody(t, rec, tt.wantStatus, tt.wantBody)
		})
	}
}

func TestEmailsSetTimeZone(t *testing.T) {
	tests := []struct {
		name       string
		body       string
		wantZone   *string
		setErr     error
		wantStatus int
		wantBody   string
	}{
		{name: "saved", body: `{"time_zone":"America/Los_Angeles"}`, wantZone: new("America/Los_Angeles"), wantStatus: http.StatusNoContent},
		{name: "not a zone", body: `{"time_zone":"Mars/Base"}`, wantZone: new("Mars/Base"), setErr: reminder.ErrBadTimeZone, wantStatus: http.StatusBadRequest,
			wantBody: `{"error":{"code":"validation_error","message":"time_zone must be an IANA time zone, like America/New_York"}}`},
		{name: "a login disabled since signing in", body: `{"time_zone":"UTC"}`, wantZone: new("UTC"), setErr: reminder.ErrNoUser, wantStatus: http.StatusUnauthorized,
			wantBody: `{"error":{"code":"unauthorized","message":"sign in required"}}`},
		{name: "database error", body: `{"time_zone":"UTC"}`, wantZone: new("UTC"), setErr: errors.New("db down"), wantStatus: http.StatusInternalServerError, wantBody: internalBody},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			svc := mocks.NewEmailService(t)
			if tt.wantZone != nil {
				svc.EXPECT().SetTimeZone(mock.Anything, testUser.ID, *tt.wantZone).Return(tt.setErr)
			}
			req := httptest.NewRequest(http.MethodPut, "/api/me/time-zone", strings.NewReader(tt.body))
			req.Header.Set("Content-Type", "application/json")

			rec := serveAs(t, auth.RoleMember, handler.NewEmails(svc).SetTimeZone, req)

			assertBody(t, rec, tt.wantStatus, tt.wantBody)
		})
	}
}
