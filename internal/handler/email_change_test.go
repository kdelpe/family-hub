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
	"github.com/stretchr/testify/require"

	"github.com/kdelpe/family-hub/internal/auth"
	"github.com/kdelpe/family-hub/internal/handler"
	"github.com/kdelpe/family-hub/internal/handler/mocks"
)

func TestRequestEmailChange(t *testing.T) {
	const body = `{"current_password":"pw","new_password":""}`
	const good = `{"current_password":"pw","new_email":"new@example.com"}`
	errBody := func(code, msg string) string { return `{"error":{"code":"` + code + `","message":"` + msg + `"}}` }

	tests := []struct {
		name       string
		session    bool
		body       string
		reqErr     error
		wantReq    bool
		wantStatus int
		wantBody   string
	}{
		{name: "link sent", session: true, body: good, wantReq: true, wantStatus: http.StatusAccepted},
		{name: "wrong current password", session: true, body: good, wantReq: true, reqErr: auth.ErrInvalidCredentials, wantStatus: http.StatusBadRequest,
			wantBody: errBody("wrong_password", "current password is incorrect")},
		{name: "not an email", session: true, body: good, wantReq: true, reqErr: auth.ErrInvalidEmail, wantStatus: http.StatusBadRequest,
			wantBody: errBody("invalid_email", auth.ErrInvalidEmail.Error())},
		{name: "same email", session: true, body: good, wantReq: true, reqErr: auth.ErrSameEmail, wantStatus: http.StatusBadRequest,
			wantBody: `{"error":{"code":"same_email","message":"that's already your email"}}`},
		{name: "taken", session: true, body: good, wantReq: true, reqErr: auth.ErrEmailTaken, wantStatus: http.StatusConflict,
			wantBody: errBody("email_taken", auth.ErrEmailTaken.Error())},
		{name: "mail failed", session: true, body: good, wantReq: true, reqErr: auth.ErrEmailNotSent, wantStatus: http.StatusBadGateway,
			wantBody: `{"error":{"code":"mail_failed","message":"the email couldn't be sent; try again"}}`},
		{name: "too many wrong attempts", session: true, body: good, wantReq: true, reqErr: &auth.RateLimitedError{RetryAfter: time.Minute},
			wantStatus: http.StatusTooManyRequests, wantBody: errBody("rate_limited", "too many attempts, try again later")},
		{name: "signed out meanwhile", session: true, body: good, wantReq: true, reqErr: auth.ErrNoSession, wantStatus: http.StatusUnauthorized, wantBody: unauthorizedBody},
		{name: "busy", session: true, body: good, wantReq: true, reqErr: auth.ErrBusy, wantStatus: http.StatusServiceUnavailable,
			wantBody: errBody("busy", "try again in a moment")},
		{name: "database error", session: true, body: good, wantReq: true, reqErr: errors.New("db down"), wantStatus: http.StatusInternalServerError, wantBody: internalBody},
		{name: "unknown field", session: true, body: body, wantStatus: http.StatusBadRequest, wantBody: errBody("bad_request", "invalid JSON body")},
		{name: "mounted without a session gate", body: good, wantStatus: http.StatusInternalServerError, wantBody: internalBody},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			svc := mocks.NewEmailChanger(t)
			if tt.wantReq {
				in := auth.ChangeEmailInput{UserID: testUser.ID, SessionToken: "tok", CurrentPassword: "pw", NewEmail: "new@example.com"}
				svc.EXPECT().Request(mock.Anything, in).Return(tt.reqErr)
			}
			req := httptest.NewRequest(http.MethodPost, "/api/auth/email/change", strings.NewReader(tt.body))
			req.Header.Set("Content-Type", "application/json")
			req.AddCookie(&http.Cookie{Name: "__Host-fh_session", Value: "tok"})
			h := http.HandlerFunc(handler.NewEmailChange(svc, handler.NewSessionCookie(true)).Request)
			rec := httptest.NewRecorder()

			if tt.session {
				sessions := mocks.NewSessionAuthenticator(t)
				sessions.EXPECT().Authenticate(mock.Anything, "tok").Return(auth.Session{UserID: testUser.ID, Role: auth.RoleMember}, nil)
				handler.NewSessionGate(sessions, handler.NewSessionCookie(true)).Require(h).ServeHTTP(rec, req)
			} else {
				h.ServeHTTP(rec, req)
			}

			assert.Equal(t, tt.wantStatus, rec.Code)
			if tt.wantBody == "" {
				assert.Empty(t, rec.Body.String())
				assert.Empty(t, rec.Result().Cookies(), "still signed in until the link is used")
				return
			}
			assert.JSONEq(t, tt.wantBody, rec.Body.String())
		})
	}
}

func TestConfirmEmailChange(t *testing.T) {
	tests := []struct {
		name           string
		otherLoginHere bool
		confirmErr     error
		wantStatus     int
		wantBody       string
	}{
		{name: "changed", wantStatus: http.StatusOK, wantBody: `{"email":"new@example.com","other_login_here":false}`},
		{name: "changed, someone else signed in here", otherLoginHere: true, wantStatus: http.StatusOK,
			wantBody: `{"email":"new@example.com","other_login_here":true}`},
		{name: "bad link", confirmErr: auth.ErrInvalidToken, wantStatus: http.StatusBadRequest,
			wantBody: `{"error":{"code":"invalid_token","message":"this link is invalid, used or expired; ask for a new one"}}`},
		{name: "wrong password", confirmErr: auth.ErrInvalidCredentials, wantStatus: http.StatusBadRequest,
			wantBody: `{"error":{"code":"wrong_password","message":"current password is incorrect"}}`},
		{name: "too many wrong passwords", confirmErr: auth.ErrLinkLocked, wantStatus: http.StatusBadRequest,
			wantBody: `{"error":{"code":"link_locked","message":"too many wrong passwords; this link no longer works, ask for a new one"}}`},
		{name: "taken meanwhile", confirmErr: auth.ErrEmailTaken, wantStatus: http.StatusConflict,
			wantBody: `{"error":{"code":"email_taken","message":"` + auth.ErrEmailTaken.Error() + `"}}`},
		{name: "busy", confirmErr: auth.ErrBusy, wantStatus: http.StatusServiceUnavailable, wantBody: `{"error":{"code":"busy","message":"try again in a moment"}}`},
		{name: "database error", confirmErr: errors.New("db down"), wantStatus: http.StatusInternalServerError, wantBody: internalBody},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			svc := mocks.NewEmailChanger(t)
			var done auth.Confirmed
			if tt.confirmErr == nil {
				done = auth.Confirmed{Email: "new@example.com", OtherLoginHere: tt.otherLoginHere}
			}
			svc.EXPECT().Confirm(mock.Anything, "link", "pw", "tok").Return(done, tt.confirmErr)
			req := httptest.NewRequest(http.MethodPost, "/api/auth/email/confirm", strings.NewReader(`{"token":"link","current_password":"pw"}`))
			req.Header.Set("Content-Type", "application/json")
			req.AddCookie(&http.Cookie{Name: "__Host-fh_session", Value: "tok"})
			rec := httptest.NewRecorder()

			handler.NewEmailChange(svc, handler.NewSessionCookie(true)).Confirm(rec, req)

			assert.Equal(t, tt.wantStatus, rec.Code)
			assert.JSONEq(t, tt.wantBody, rec.Body.String())
			cookies := rec.Result().Cookies()
			switch {
			case tt.confirmErr != nil:
				assert.Empty(t, cookies)
			case !tt.otherLoginHere:
				require.Len(t, cookies, 1, "this browser is signed out: they sign in with the new email")
				assert.Negative(t, cookies[0].MaxAge)
			default:
				assert.Empty(t, cookies, "someone else signed in here stays signed in")
			}
		})
	}
}
