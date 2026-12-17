package media

import (
	"bytes"
	"context"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/kdelpe/family-hub/internal/database"
	"github.com/kdelpe/family-hub/internal/storage"
	"github.com/kdelpe/family-hub/internal/storage/storagetest"
	"github.com/kdelpe/family-hub/internal/testdb"
)

const testMaxUpload = 1000

func TestCreateUploadRefusesWhatCantBeShown(t *testing.T) {
	tests := []struct {
		name    string
		in      UploadInput
		wantMsg string
	}{
		{name: "HEIC", in: UploadInput{MimeType: "image/heic", SizeBytes: 10}, wantMsg: "HEIC photos can't be shown yet"},
		{name: "a GIF", in: UploadInput{MimeType: "image/gif", SizeBytes: 10}, wantMsg: "only JPEG, PNG and WebP"},
		{name: "a video, for now", in: UploadInput{MimeType: "video/mp4", SizeBytes: 10}, wantMsg: "only JPEG, PNG and WebP"},
		{name: "empty", in: UploadInput{MimeType: "image/jpeg"}, wantMsg: "a photo must be 1 to 1000 bytes"},
		{name: "over the cap", in: UploadInput{MimeType: "image/jpeg", SizeBytes: testMaxUpload + 1}, wantMsg: "a photo must be 1 to 1000 bytes"},
		{name: "an empty display copy", in: UploadInput{MimeType: "image/jpeg", SizeBytes: 10, DisplaySizeBytes: new(int64(0))}, wantMsg: "the display copy must be"},
		{name: "a display copy as big as an original", in: UploadInput{MimeType: "image/jpeg", SizeBytes: 10, DisplaySizeBytes: new(int64(maxDisplayBytes + 1))}, wantMsg: "the display copy must be"},
		{name: "a long file name", in: UploadInput{MimeType: "image/png", SizeBytes: 10, Filename: strings.Repeat("é", maxFilenameLength+1)}, wantMsg: "the file name is longer than 255"},
		{name: "a NUL in the file name", in: UploadInput{MimeType: "image/png", SizeBytes: 10, Filename: "a\x00.png"}, wantMsg: "the file name contains a character"},
		{name: "a line break in the file name", in: UploadInput{MimeType: "image/png", SizeBytes: 10, Filename: "a\nb.png"}, wantMsg: "the file name contains a character"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			_, err := NewService(nil, nil, testMaxUpload).CreateUpload(t.Context(), uuid.New(), tt.in)

			require.ErrorIs(t, err, ErrInvalid)
			assert.ErrorContains(t, err, tt.wantMsg)
		})
	}
}

func TestUploadConfirmAndView(t *testing.T) {
	svc, pool, admin := newService(t)
	rosa, ana := insertPerson(t, pool, "Rosa", "Pierre"), insertPerson(t, pool, "Ana", "Pluviose")
	var event uuid.UUID
	require.NoError(t, pool.QueryRow(t.Context(), `INSERT INTO events (title) VALUES ('Wedding') RETURNING id`).Scan(&event))
	original, display := []byte("the full photo"), []byte("smaller")

	up, err := svc.CreateUpload(t.Context(), admin, UploadInput{
		Filename: " wedding.JPG ", MimeType: "image/jpeg", SizeBytes: int64(len(original)), DisplaySizeBytes: new(int64(len(display))), EventID: &event,
	})
	require.NoError(t, err)
	require.NotNil(t, up.Display)
	cleanUp(t, svc, pool, up.MediaID)
	_, err = svc.Get(t.Context(), up.MediaID)
	require.ErrorIs(t, err, ErrNotFound, "nothing shows before it's confirmed")

	put(t, up.Original, original)
	put(t, *up.Display, display)
	got, err := svc.Confirm(t.Context(), admin, up.MediaID, ConfirmInput{
		Caption: new(" Under the mango tree "), PersonIDs: []uuid.UUID{rosa, ana, rosa}, Width: new(int32(4000)), Height: new(int32(3000)),
	})
	require.NoError(t, err)

	want := Media{
		ID: up.MediaID, EventID: &event, Kind: "photo", MimeType: "image/jpeg", SizeBytes: int64(len(original)),
		Caption: new("Under the mango tree"), Width: new(int32(4000)), Height: new(int32(3000)), HasDisplay: true,
		People:    []Person{{ID: ana, FirstName: "Ana", LastName: new("Pluviose")}, {ID: rosa, FirstName: "Rosa", LastName: new("Pierre")}},
		CreatedAt: got.CreatedAt,
	}
	assert.Equal(t, want, got)
	again, err := svc.Get(t.Context(), up.MediaID)
	require.NoError(t, err)
	assert.Equal(t, want, again)

	for variant, body := range map[string][]byte{"display": display, "original": original} {
		link, err := svc.URL(t.Context(), up.MediaID, variant)
		require.NoError(t, err)
		assert.Equal(t, body, download(t, link), variant)
	}
	var key, filename string
	require.NoError(t, pool.QueryRow(t.Context(), `SELECT storage_key, original_filename FROM media WHERE id = $1`, up.MediaID).Scan(&key, &filename))
	assert.True(t, strings.HasSuffix(key, "/"+up.MediaID.String()+"/original.jpg"), "the extension comes from the type: %s", key)
	assert.Equal(t, "wedding.JPG", filename)
}

func TestDisplayFallsBackToTheOriginal(t *testing.T) {
	svc, pool, admin := newService(t)
	body := []byte("a profile picture")
	up, err := svc.CreateUpload(t.Context(), admin, UploadInput{MimeType: "image/png", SizeBytes: int64(len(body))})
	require.NoError(t, err)
	assert.Nil(t, up.Display)
	cleanUp(t, svc, pool, up.MediaID)
	put(t, up.Original, body)
	got, err := svc.Confirm(t.Context(), admin, up.MediaID, ConfirmInput{})
	require.NoError(t, err)
	assert.False(t, got.HasDisplay)

	link, err := svc.URL(t.Context(), up.MediaID, "display")
	require.NoError(t, err)
	assert.Equal(t, body, download(t, link))
}

func TestConfirmRefuses(t *testing.T) {
	svc, pool, admin := newService(t)
	gone := insertPerson(t, pool, "Gone", "Pierre")
	_, err := pool.Exec(t.Context(), `UPDATE persons SET deleted_at = now() WHERE id = $1`, gone)
	require.NoError(t, err)
	var other uuid.UUID
	require.NoError(t, pool.QueryRow(t.Context(), `INSERT INTO users (email, role) VALUES ('other@example.com', 'admin') RETURNING id`).Scan(&other))
	body := []byte("photo")

	tests := []struct {
		name    string
		display bool
		upload  func(up Upload)
		by      uuid.UUID
		in      ConfirmInput
		wantErr error
	}{
		{name: "before the upload arrives", upload: func(Upload) {}, by: admin, wantErr: ErrNotUploaded},
		{name: "without its display copy", display: true, upload: func(up Upload) { put(t, up.Original, body) }, by: admin, wantErr: ErrNotUploaded},
		{name: "by someone else", upload: func(up Upload) { put(t, up.Original, body) }, by: other, wantErr: ErrNotFound},
		{name: "tagging someone deleted", upload: func(up Upload) { put(t, up.Original, body) }, by: admin, in: ConfirmInput{PersonIDs: []uuid.UUID{gone}}, wantErr: ErrInvalid},
		{name: "a caption too long", upload: func(Upload) {}, by: admin, in: ConfirmInput{Caption: new(strings.Repeat("a", maxCaptionLength+1))}, wantErr: ErrInvalid},
		{name: "a zero width", upload: func(Upload) {}, by: admin, in: ConfirmInput{Width: new(int32(0))}, wantErr: ErrInvalid},
		{name: "a NUL in the caption", upload: func(Upload) {}, by: admin, in: ConfirmInput{Caption: new("a\x00b")}, wantErr: ErrInvalid},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			in := UploadInput{MimeType: "image/jpeg", SizeBytes: int64(len(body))}
			if tt.display {
				in.DisplaySizeBytes = new(int64(3))
			}
			up, err := svc.CreateUpload(t.Context(), admin, in)
			require.NoError(t, err)
			cleanUp(t, svc, pool, up.MediaID)
			tt.upload(up)

			_, err = svc.Confirm(t.Context(), tt.by, up.MediaID, tt.in)

			require.ErrorIs(t, err, tt.wantErr)
			_, err = svc.Get(t.Context(), up.MediaID)
			require.ErrorIs(t, err, ErrNotFound, "still not shown")
		})
	}
}

func TestConfirmOnlyOnce(t *testing.T) {
	svc, pool, admin := newService(t)
	body := []byte("photo")
	up, err := svc.CreateUpload(t.Context(), admin, UploadInput{MimeType: "image/webp", SizeBytes: int64(len(body))})
	require.NoError(t, err)
	cleanUp(t, svc, pool, up.MediaID)
	put(t, up.Original, body)
	_, err = svc.Confirm(t.Context(), admin, up.MediaID, ConfirmInput{})
	require.NoError(t, err)

	_, err = svc.Confirm(t.Context(), admin, up.MediaID, ConfirmInput{})

	require.ErrorIs(t, err, ErrNotFound)
}

func TestADeletedEventTakesItsPhotos(t *testing.T) {
	svc, pool, admin := newService(t)
	body := []byte("photo")
	upload := func() (Upload, uuid.UUID) {
		var event uuid.UUID
		require.NoError(t, pool.QueryRow(t.Context(), `INSERT INTO events (title) VALUES ('Wedding') RETURNING id`).Scan(&event))
		up, err := svc.CreateUpload(t.Context(), admin, UploadInput{MimeType: "image/jpeg", SizeBytes: int64(len(body)), EventID: &event})
		require.NoError(t, err)
		cleanUp(t, svc, pool, up.MediaID)
		put(t, up.Original, body)
		return up, event
	}
	deleteEvent := func(event uuid.UUID) {
		_, err := pool.Exec(t.Context(), `UPDATE events SET deleted_at = now() WHERE id = $1`, event)
		require.NoError(t, err)
	}

	shown, event := upload()
	_, err := svc.Confirm(t.Context(), admin, shown.MediaID, ConfirmInput{})
	require.NoError(t, err)
	deleteEvent(event)
	_, err = svc.Get(t.Context(), shown.MediaID)
	require.ErrorIs(t, err, ErrNotFound)
	_, err = svc.URL(t.Context(), shown.MediaID, "original")
	require.ErrorIs(t, err, ErrNotFound)

	late, event := upload()
	deleteEvent(event)
	_, err = svc.Confirm(t.Context(), admin, late.MediaID, ConfirmInput{})
	require.ErrorIs(t, err, ErrInvalid)
	assert.ErrorContains(t, err, "that event was deleted")
}

func TestCreateUploadNeedsAnEventThatsThere(t *testing.T) {
	svc, _, admin := newService(t)

	_, err := svc.CreateUpload(t.Context(), admin, UploadInput{MimeType: "image/jpeg", SizeBytes: 5, EventID: new(uuid.New())})

	require.ErrorIs(t, err, ErrInvalid)
	assert.ErrorContains(t, err, "that event isn't there")
}

func TestURLRefusesAnUnknownVariant(t *testing.T) {
	_, err := NewService(nil, nil, testMaxUpload).URL(t.Context(), uuid.New(), "thumb")

	require.ErrorIs(t, err, ErrInvalid)
}

func newService(t *testing.T) (*Service, *pgxpool.Pool, uuid.UUID) {
	t.Helper()
	store := storagetest.New(t)
	pool := testdb.MigratedPool(t, database.MigrateUp)
	var admin uuid.UUID
	require.NoError(t, pool.QueryRow(t.Context(), `INSERT INTO users (email, role) VALUES ('admin@example.com', 'admin') RETURNING id`).Scan(&admin))
	return NewService(pool, store, testMaxUpload), pool, admin
}

func insertPerson(t *testing.T, pool *pgxpool.Pool, first, last string) uuid.UUID {
	t.Helper()
	var id uuid.UUID
	require.NoError(t, pool.QueryRow(t.Context(), `INSERT INTO persons (first_name, last_name) VALUES ($1, $2) RETURNING id`, first, last).Scan(&id))
	return id
}

// cleanUp removes what a test put in the shared test bucket.
func cleanUp(t *testing.T, svc *Service, pool *pgxpool.Pool, id uuid.UUID) {
	t.Helper()
	var key string
	var variants []byte
	require.NoError(t, pool.QueryRow(t.Context(), `SELECT storage_key, variants FROM media WHERE id = $1`, id).Scan(&key, &variants))
	t.Cleanup(func() {
		for _, k := range []string{key, variantKey(variants, displayVariant)} {
			if k != "" {
				// t.Context is canceled before cleanups run.
				_ = svc.store.Delete(context.Background(), k)
			}
		}
	})
}

func put(t *testing.T, up storage.Upload, body []byte) {
	t.Helper()
	req, err := http.NewRequestWithContext(t.Context(), http.MethodPut, up.URL, bytes.NewReader(body))
	require.NoError(t, err)
	for name, value := range up.Headers {
		req.Header.Set(name, value)
	}
	resp, err := http.DefaultClient.Do(req)
	require.NoError(t, err)
	_ = resp.Body.Close()
	require.Equal(t, http.StatusOK, resp.StatusCode)
}

func download(t *testing.T, link string) []byte {
	t.Helper()
	req, err := http.NewRequestWithContext(t.Context(), http.MethodGet, link, nil)
	require.NoError(t, err)
	resp, err := http.DefaultClient.Do(req)
	require.NoError(t, err)
	defer func() { _ = resp.Body.Close() }()
	body, err := io.ReadAll(resp.Body)
	require.NoError(t, err)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	return body
}
