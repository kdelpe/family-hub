package handler_test

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/mock"

	"github.com/kdelpe/family-hub/internal/auth"
	"github.com/kdelpe/family-hub/internal/family"
	"github.com/kdelpe/family-hub/internal/handler"
	"github.com/kdelpe/family-hub/internal/handler/mocks"
	"github.com/kdelpe/family-hub/internal/media"
	"github.com/kdelpe/family-hub/internal/storage"
)

var (
	testMediaID = uuid.MustParse("01890000-0000-7000-8000-0000000000aa")
	testMedia   = media.Media{
		ID: testMediaID, EventID: &testEventID, Kind: "photo", MimeType: "image/jpeg", SizeBytes: 2048, Caption: new("Under the mango tree"),
		Width: new(int32(4000)), Height: new(int32(3000)), HasDisplay: true,
		People:    []media.Person{{ID: testPersonID, FirstName: "Rosa", LastName: new("Pierre")}},
		CreatedAt: time.Date(2026, 12, 16, 15, 4, 5, 0, time.UTC),
	}
	testMediaBody = `{"id":"` + testMediaID.String() + `","event_id":"` + testEventID.String() + `","kind":"photo","mime_type":"image/jpeg",
		"size_bytes":2048,"caption":"Under the mango tree","width":4000,"height":3000,"has_display":true,
		"people":[{"id":"` + testPersonID.String() + `","first_name":"Rosa","last_name":"Pierre","nickname":null}],"created_at":"2026-12-16T15:04:05Z"}`
	mediaNotFoundBody = `{"error":{"code":"not_found","message":"media not found"}}`
	testUpload        = storage.Upload{URL: "https://media.example.com/o?sig", Headers: map[string]string{"Content-Type": "image/jpeg"}}
)

func TestCreateUpload(t *testing.T) {
	tests := []struct {
		name       string
		body       string
		wantInput  *media.UploadInput
		upload     media.Upload
		createErr  error
		wantStatus int
		wantBody   string
	}{
		{
			name: "with a display copy", body: `{"filename":"w.jpg","mime_type":"image/jpeg","size_bytes":2048,"display_size_bytes":512,"event_id":"` + testEventID.String() + `"}`,
			wantInput:  &media.UploadInput{Filename: "w.jpg", MimeType: "image/jpeg", SizeBytes: 2048, DisplaySizeBytes: new(int64(512)), EventID: &testEventID},
			upload:     media.Upload{MediaID: testMediaID, Original: testUpload, Display: &storage.Upload{URL: "https://media.example.com/d?sig", Headers: map[string]string{"Content-Type": "image/jpeg"}}},
			wantStatus: http.StatusCreated,
			wantBody: `{"media_id":"` + testMediaID.String() + `","url":"https://media.example.com/o?sig","headers":{"Content-Type":"image/jpeg"},
				"display_url":"https://media.example.com/d?sig","display_headers":{"Content-Type":"image/jpeg"}}`,
		},
		{
			name: "the original only", body: `{"mime_type":"image/png","size_bytes":10}`,
			wantInput: &media.UploadInput{MimeType: "image/png", SizeBytes: 10}, upload: media.Upload{MediaID: testMediaID, Original: testUpload},
			wantStatus: http.StatusCreated,
			wantBody:   `{"media_id":"` + testMediaID.String() + `","url":"https://media.example.com/o?sig","headers":{"Content-Type":"image/jpeg"}}`,
		},
		{
			name: "refused by the service", body: `{"mime_type":"image/heic","size_bytes":10}`, wantInput: &media.UploadInput{MimeType: "image/heic", SizeBytes: 10},
			createErr: errors.Join(media.ErrInvalid, errors.New("HEIC photos can't be shown yet")), wantStatus: http.StatusBadRequest,
			wantBody: `{"error":{"code":"validation_error","message":"invalid media\nHEIC photos can't be shown yet"}}`,
		},
		{name: "a story recording isn't taken yet", body: `{"mime_type":"video/mp4","size_bytes":10,"for_story":true}`, wantStatus: http.StatusBadRequest, wantBody: badJSONBody},
		{name: "busy", body: `{"mime_type":"image/png","size_bytes":10}`, wantInput: &media.UploadInput{MimeType: "image/png", SizeBytes: 10}, createErr: auth.ErrBusy,
			wantStatus: http.StatusServiceUnavailable, wantBody: busyBody},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			svc := mocks.NewMediaService(t)
			if tt.wantInput != nil {
				svc.EXPECT().CreateUpload(mock.Anything, testUser.ID, *tt.wantInput).Return(tt.upload, tt.createErr)
			}
			req := httptest.NewRequest(http.MethodPost, "/api/media/upload-url", strings.NewReader(tt.body))
			req.Header.Set("Content-Type", "application/json")

			rec := serveAs(t, auth.RoleAdmin, handler.NewMedia(svc).CreateUpload, req)

			assertBody(t, rec, tt.wantStatus, tt.wantBody)
		})
	}
}

func TestConfirmMedia(t *testing.T) {
	tests := []struct {
		name       string
		id         string
		body       string
		wantInput  *media.ConfirmInput
		confirmErr error
		wantStatus int
		wantBody   string
	}{
		{
			name: "confirmed", body: `{"caption":"Under the mango tree","person_ids":["` + testPersonID.String() + `"],"width":4000,"height":3000}`,
			wantInput:  &media.ConfirmInput{Caption: new("Under the mango tree"), PersonIDs: []uuid.UUID{testPersonID}, Width: new(int32(4000)), Height: new(int32(3000))},
			wantStatus: http.StatusOK, wantBody: testMediaBody,
		},
		{name: "not arrived yet", body: `{}`, wantInput: &media.ConfirmInput{}, confirmErr: media.ErrNotUploaded, wantStatus: http.StatusConflict,
			wantBody: `{"error":{"code":"not_uploaded","message":"the upload hasn't arrived in full"}}`},
		{name: "someone else's, or already confirmed", body: `{}`, wantInput: &media.ConfirmInput{}, confirmErr: media.ErrNotFound,
			wantStatus: http.StatusNotFound, wantBody: mediaNotFoundBody},
		{name: "not a media id", id: "42", body: `{}`, wantStatus: http.StatusNotFound, wantBody: mediaNotFoundBody},
		{name: "bucket error", body: `{}`, wantInput: &media.ConfirmInput{}, confirmErr: errors.New("bucket down"),
			wantStatus: http.StatusInternalServerError, wantBody: internalBody},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			svc := mocks.NewMediaService(t)
			if tt.wantInput != nil {
				svc.EXPECT().Confirm(mock.Anything, testUser.ID, testMediaID, *tt.wantInput).Return(testMedia, tt.confirmErr)
			}
			id := mediaIDOr(tt.id)
			req := httptest.NewRequest(http.MethodPost, "/api/media/"+id+"/confirm", strings.NewReader(tt.body))
			req.Header.Set("Content-Type", "application/json")

			rec := serveAs(t, auth.RoleAdmin, handler.NewMedia(svc).Confirm, withURLParam(req, "id", id))

			assertBody(t, rec, tt.wantStatus, tt.wantBody)
		})
	}
}

func TestGetMedia(t *testing.T) {
	tests := []struct {
		name       string
		getErr     error
		wantStatus int
		wantBody   string
	}{
		{name: "found", wantStatus: http.StatusOK, wantBody: testMediaBody},
		{name: "pending, deleted or unknown", getErr: media.ErrNotFound, wantStatus: http.StatusNotFound, wantBody: mediaNotFoundBody},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			svc := mocks.NewMediaService(t)
			svc.EXPECT().Get(mock.Anything, testMediaID).Return(testMedia, tt.getErr)
			req := withURLParam(httptest.NewRequest(http.MethodGet, "/api/media/"+testMediaID.String(), nil), "id", testMediaID.String())

			rec := serveAs(t, auth.RoleMember, handler.NewMedia(svc).Get, req)

			assertBody(t, rec, tt.wantStatus, tt.wantBody)
		})
	}
}

func TestMediaURL(t *testing.T) {
	tests := []struct {
		name        string
		query       string
		wantVariant string
		urlErr      error
		wantStatus  int
		wantBody    string
	}{
		{name: "the display copy by default", wantVariant: "display", wantStatus: http.StatusOK, wantBody: `{"url":"https://media.example.com/x?sig"}`},
		{name: "the original", query: "?variant=original", wantVariant: "original", wantStatus: http.StatusOK, wantBody: `{"url":"https://media.example.com/x?sig"}`},
		{name: "an unknown variant", query: "?variant=thumb", wantVariant: "thumb", urlErr: errors.Join(media.ErrInvalid, errors.New("variant must be original or display")),
			wantStatus: http.StatusBadRequest, wantBody: `{"error":{"code":"validation_error","message":"invalid media\nvariant must be original or display"}}`},
		{name: "not there", wantVariant: "display", urlErr: media.ErrNotFound, wantStatus: http.StatusNotFound, wantBody: mediaNotFoundBody},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			svc := mocks.NewMediaService(t)
			svc.EXPECT().URL(mock.Anything, testMediaID, tt.wantVariant).Return("https://media.example.com/x?sig", tt.urlErr)
			req := httptest.NewRequest(http.MethodGet, "/api/media/"+testMediaID.String()+"/url"+tt.query, nil)

			rec := serveAs(t, auth.RoleMember, handler.NewMedia(svc).URL, withURLParam(req, "id", testMediaID.String()))

			assertBody(t, rec, tt.wantStatus, tt.wantBody)
		})
	}
}

func mediaIDOr(id string) string {
	if id == "" {
		return testMediaID.String()
	}
	return id
}

func TestAvatarUploadURL(t *testing.T) {
	tests := []struct {
		name       string
		body       string
		createErr  error
		wantCall   bool
		wantStatus int
		wantBody   string
	}{
		{name: "signed", body: `{"mime_type":"image/jpeg","size_bytes":4096}`, wantCall: true, wantStatus: http.StatusCreated,
			wantBody: `{"media_id":"` + testMediaID.String() + `","url":"https://media.example.com/o?sig","headers":{"Content-Type":"image/jpeg"}}`},
		{name: "someone else's", body: `{"mime_type":"image/jpeg","size_bytes":4096}`, wantCall: true, createErr: media.ErrForbidden,
			wantStatus: http.StatusForbidden, wantBody: `{"error":{"code":"forbidden","message":"you can only change your own picture"}}`},
		{name: "a display copy isn't taken", body: `{"mime_type":"image/jpeg","size_bytes":4096,"display_size_bytes":10}`, wantStatus: http.StatusBadRequest, wantBody: badJSONBody},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			svc := mocks.NewMediaService(t)
			if tt.wantCall {
				svc.EXPECT().CreateAvatarUpload(mock.Anything, memberViewer, testPersonID, media.AvatarInput{MimeType: "image/jpeg", SizeBytes: 4096}).
					Return(media.Upload{MediaID: testMediaID, Original: testUpload}, tt.createErr)
			}
			req := httptest.NewRequest(http.MethodPost, "/api/persons/"+testPersonID.String()+"/avatar/upload-url", strings.NewReader(tt.body))
			req.Header.Set("Content-Type", "application/json")

			rec := serveWith(t, memberSession, handler.NewMedia(svc).AvatarUploadURL, withURLParam(req, "id", testPersonID.String()))

			assertBody(t, rec, tt.wantStatus, tt.wantBody)
		})
	}
}

func TestSetAndRemoveAvatar(t *testing.T) {
	tests := []struct {
		name       string
		remove     bool
		err        error
		wantStatus int
		wantBody   string
	}{
		{name: "set", wantStatus: http.StatusNoContent},
		{name: "set, not arrived", err: media.ErrNotUploaded, wantStatus: http.StatusConflict,
			wantBody: `{"error":{"code":"not_uploaded","message":"the upload hasn't arrived in full"}}`},
		{name: "set on someone deleted", err: family.ErrPersonNotFound, wantStatus: http.StatusNotFound, wantBody: personNotFoundBody},
		{name: "removed", remove: true, wantStatus: http.StatusNoContent},
		{name: "remove someone else's", remove: true, err: media.ErrForbidden, wantStatus: http.StatusForbidden,
			wantBody: `{"error":{"code":"forbidden","message":"you can only change your own picture"}}`},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			svc := mocks.NewMediaService(t)
			path := "/api/persons/" + testPersonID.String() + "/avatar"
			var req *http.Request
			var serve http.HandlerFunc
			if tt.remove {
				svc.EXPECT().RemoveAvatar(mock.Anything, memberViewer, testPersonID).Return(tt.err)
				req, serve = httptest.NewRequest(http.MethodDelete, path, nil), handler.NewMedia(svc).RemoveAvatar
			} else {
				svc.EXPECT().SetAvatar(mock.Anything, memberViewer, testPersonID, testMediaID, new(int32(512)), new(int32(512))).Return(tt.err)
				req = httptest.NewRequest(http.MethodPut, path, strings.NewReader(`{"media_id":"`+testMediaID.String()+`","width":512,"height":512}`))
				req.Header.Set("Content-Type", "application/json")
				serve = handler.NewMedia(svc).SetAvatar
			}

			rec := serveWith(t, memberSession, serve, withURLParam(req, "id", testPersonID.String()))

			if tt.wantBody == "" {
				if rec.Code != tt.wantStatus {
					t.Fatalf("status %d, want %d: %s", rec.Code, tt.wantStatus, rec.Body)
				}
				return
			}
			assertBody(t, rec, tt.wantStatus, tt.wantBody)
		})
	}
}

func TestListMedia(t *testing.T) {
	tests := []struct {
		name       string
		query      string
		albumErr   error
		wantStatus int
		wantBody   string
	}{
		{name: "an event's album", query: "?event_id=" + testEventID.String(), wantStatus: http.StatusOK,
			wantBody: `{"media":[` + strings.TrimSuffix(testMediaBody, "}") + `,"url":"https://media.example.com/d?sig"}]}`},
		{name: "a missing or deleted event", query: "?event_id=" + testEventID.String(), albumErr: media.ErrEventNotFound,
			wantStatus: http.StatusNotFound, wantBody: `{"error":{"code":"not_found","message":"event not found"}}`},
		{name: "not an id", query: "?event_id=abc", wantStatus: http.StatusNotFound,
			wantBody: `{"error":{"code":"not_found","message":"event not found"}}`},
		{name: "no event", query: "", wantStatus: http.StatusBadRequest,
			wantBody: `{"error":{"code":"validation_error","message":"event_id is required"}}`},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			svc := mocks.NewMediaService(t)
			if strings.Contains(tt.query, testEventID.String()) {
				svc.EXPECT().Album(mock.Anything, testEventID).Return([]media.AlbumItem{{Media: testMedia, URL: "https://media.example.com/d?sig"}}, tt.albumErr)
			}
			req := httptest.NewRequest(http.MethodGet, "/api/media"+tt.query, nil)

			rec := serveAs(t, auth.RoleMember, handler.NewMedia(svc).List, req)

			assertBody(t, rec, tt.wantStatus, tt.wantBody)
		})
	}
}

func TestMediaCovers(t *testing.T) {
	tests := []struct {
		name       string
		covers     []media.Cover
		coversErr  error
		wantStatus int
		wantBody   string
	}{
		{name: "every event's cover, count and people", covers: []media.Cover{{EventID: testEventID, Kind: "photo", URL: "https://media.example.com/c?sig", Photos: 3, Videos: 1,
			People: []media.Person{{ID: testPersonID, FirstName: "Rosa"}}}},
			wantStatus: http.StatusOK, wantBody: `{"covers":[{"event_id":"` + testEventID.String() + `","kind":"photo","url":"https://media.example.com/c?sig","photos":3,"videos":1,` +
				`"people":[{"id":"` + testPersonID.String() + `","first_name":"Rosa","last_name":null,"nickname":null}]}]}`},
		{name: "no photos anywhere", covers: []media.Cover{}, wantStatus: http.StatusOK, wantBody: `{"covers":[]}`},
		{name: "bucket error", coversErr: errors.New("bucket down"), wantStatus: http.StatusInternalServerError, wantBody: internalBody},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			svc := mocks.NewMediaService(t)
			svc.EXPECT().Covers(mock.Anything).Return(tt.covers, tt.coversErr)
			req := httptest.NewRequest(http.MethodGet, "/api/media/covers", nil)

			rec := serveAs(t, auth.RoleMember, handler.NewMedia(svc).Covers, req)

			assertBody(t, rec, tt.wantStatus, tt.wantBody)
		})
	}
}

func TestUpdateMedia(t *testing.T) {
	tests := []struct {
		name      string
		body      string
		wantPatch media.Patch
	}{
		{name: "a new caption", body: `{"caption":"At the beach"}`,
			wantPatch: media.Patch{Caption: family.Opt[*string]{Set: true, Value: new("At the beach")}}},
		{name: "the caption cleared", body: `{"caption":null}`,
			wantPatch: media.Patch{Caption: family.Opt[*string]{Set: true}}},
		{name: "new people only", body: `{"person_ids":["` + testPersonID.String() + `"]}`,
			wantPatch: media.Patch{PersonIDs: family.Opt[[]uuid.UUID]{Set: true, Value: []uuid.UUID{testPersonID}}}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			svc := mocks.NewMediaService(t)
			svc.EXPECT().Update(mock.Anything, testMediaID, tt.wantPatch).Return(testMedia, nil)
			req := withURLParam(httptest.NewRequest(http.MethodPatch, "/api/media/"+testMediaID.String(), strings.NewReader(tt.body)), "id", testMediaID.String())
			req.Header.Set("Content-Type", "application/json")

			rec := serveAs(t, auth.RoleAdmin, handler.NewMedia(svc).Update, req)

			assertBody(t, rec, http.StatusOK, testMediaBody)
		})
	}
}

func TestDeleteMedia(t *testing.T) {
	tests := []struct {
		name       string
		deleteErr  error
		wantStatus int
	}{
		{name: "deleted", wantStatus: http.StatusNoContent},
		{name: "not an event photo, or gone", deleteErr: media.ErrNotFound, wantStatus: http.StatusNotFound},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			svc := mocks.NewMediaService(t)
			svc.EXPECT().Delete(mock.Anything, testMediaID).Return(tt.deleteErr)
			req := withURLParam(httptest.NewRequest(http.MethodDelete, "/api/media/"+testMediaID.String(), nil), "id", testMediaID.String())

			rec := serveAs(t, auth.RoleAdmin, handler.NewMedia(svc).Delete, req)

			if rec.Code != tt.wantStatus {
				t.Fatalf("status %d, want %d: %s", rec.Code, tt.wantStatus, rec.Body)
			}
		})
	}
}
