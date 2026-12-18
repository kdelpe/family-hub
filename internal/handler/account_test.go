package handler_test

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"

	"github.com/kdelpe/family-hub/internal/auth"
	"github.com/kdelpe/family-hub/internal/handler"
	"github.com/kdelpe/family-hub/internal/handler/mocks"
)

func TestCloseAccount(t *testing.T) {
	const good = `{"current_password":"pw","remove_contacts":true}`
	errBody := func(code, msg string) string { return `{"error":{"code":"` + code + `","message":"` + msg + `"}}` }

	tests := []struct {
		name       string
		session    bool
		body       string
		closeErr   error
		wantClose  bool
		wantStatus int
		wantBody   string
	}{
		{name: "closed, and signed out here", session: true, body: good, wantClose: true, wantStatus: http.StatusNoContent},
		{name: "wrong current password", session: true, body: good, wantClose: true, closeErr: auth.ErrInvalidCredentials, wantStatus: http.StatusBadRequest,
			wantBody: errBody("wrong_password", "current password is incorrect")},
		{name: "the last admin", session: true, body: good, wantClose: true, closeErr: auth.ErrLastAdmin, wantStatus: http.StatusConflict,
			wantBody: errBody("last_admin", "make someone else an admin before closing your account")},
		{name: "too many wrong attempts", session: true, body: good, wantClose: true, closeErr: &auth.RateLimitedError{RetryAfter: time.Minute},
			wantStatus: http.StatusTooManyRequests, wantBody: errBody("rate_limited", "too many attempts, try again later")},
		{name: "signed out meanwhile", session: true, body: good, wantClose: true, closeErr: auth.ErrNoSession, wantStatus: http.StatusUnauthorized, wantBody: unauthorizedBody},
		{name: "busy", session: true, body: good, wantClose: true, closeErr: auth.ErrBusy, wantStatus: http.StatusServiceUnavailable,
			wantBody: errBody("busy", "try again in a moment")},
		{name: "database error", session: true, body: good, wantClose: true, closeErr: errors.New("db down"), wantStatus: http.StatusInternalServerError, wantBody: internalBody},
		{name: "unknown field", session: true, body: `{"current_password":"pw","delete":true}`, wantStatus: http.StatusBadRequest,
			wantBody: errBody("bad_request", "invalid JSON body")},
		{name: "mounted without a session gate", body: good, wantStatus: http.StatusInternalServerError, wantBody: internalBody},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			svc := mocks.NewAccountCloser(t)
			if tt.wantClose {
				in := auth.CloseAccountInput{UserID: testUser.ID, SessionToken: "tok", CurrentPassword: "pw", RemoveContacts: true}
				svc.EXPECT().Close(mock.Anything, in).Return(tt.closeErr)
			}
			req := httptest.NewRequest(http.MethodPost, "/api/auth/account/close", strings.NewReader(tt.body))
			req.Header.Set("Content-Type", "application/json")
			req.AddCookie(&http.Cookie{Name: "__Host-fh_session", Value: "tok"})
			h := http.HandlerFunc(handler.NewAccount(svc, handler.NewSessionCookie(true)).Close)
			rec := httptest.NewRecorder()

			if tt.session {
				sessions := mocks.NewSessionAuthenticator(t)
				sessions.EXPECT().Authenticate(mock.Anything, "tok").Return(auth.Session{UserID: testUser.ID, Role: auth.RoleMember}, nil)
				handler.NewSessionGate(sessions, handler.NewSessionCookie(true)).Require(h).ServeHTTP(rec, req)
			} else {
				h.ServeHTTP(rec, req)
			}

			assert.Equal(t, tt.wantStatus, rec.Code)
			if tt.wantStatus == http.StatusNoContent {
				cookies := rec.Result().Cookies()
				if assert.Len(t, cookies, 1) {
					assert.Equal(t, -1, cookies[0].MaxAge, "this browser is signed out")
				}
				return
			}
			assert.JSONEq(t, tt.wantBody, rec.Body.String())
		})
	}
}
