package storage_test

import (
	"bytes"
	"context"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/kdelpe/family-hub/internal/storage"
	"github.com/kdelpe/family-hub/internal/storage/storagetest"
)

func testStorage(t *testing.T) (*storage.S3, string) {
	t.Helper()
	return storagetest.New(t), storagetest.Origin()
}

func testKey(t *testing.T, s *storage.S3) string {
	t.Helper()
	key := "test/" + uuid.NewString() + ".jpg"
	t.Cleanup(func() { _ = s.Delete(context.Background(), key) })
	return key
}

func put(t *testing.T, up storage.Upload, body []byte) int {
	t.Helper()
	req, err := http.NewRequestWithContext(t.Context(), http.MethodPut, up.URL, bytes.NewReader(body))
	require.NoError(t, err)
	for name, value := range up.Headers {
		req.Header.Set(name, value)
	}
	resp, err := http.DefaultClient.Do(req)
	require.NoError(t, err)
	_ = resp.Body.Close()
	return resp.StatusCode
}

func TestUploadCheckAndDelete(t *testing.T) {
	s, _ := testStorage(t)
	key := testKey(t, s)
	body := []byte("a small photo")

	up, err := s.PresignPut(t.Context(), key, "image/jpeg", int64(len(body)))
	require.NoError(t, err)
	assert.Equal(t, map[string]string{"Content-Type": "image/jpeg"}, up.Headers, "the browser sends only Content-Type")
	require.Equal(t, http.StatusOK, put(t, up, body))

	got, err := s.Head(t.Context(), key)
	require.NoError(t, err)
	assert.Equal(t, storage.Object{Size: int64(len(body)), ContentType: "image/jpeg"}, got)

	require.NoError(t, s.Delete(t.Context(), key))
	_, err = s.Head(t.Context(), key)
	require.ErrorIs(t, err, storage.ErrNotFound)
	require.NoError(t, s.Delete(t.Context(), key), "deleting a missing key is fine")
}

// The signed Content-Length is what enforces the upload cap (§9.1).
func TestUploadRefusesAnotherLength(t *testing.T) {
	s, _ := testStorage(t)
	tests := []struct {
		name string
		body string
	}{
		{"longer", "123456"},
		{"shorter", "1234"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			key := testKey(t, s)
			up, err := s.PresignPut(t.Context(), key, "image/jpeg", 5)
			require.NoError(t, err)

			assert.GreaterOrEqual(t, put(t, up, []byte(tt.body)), 400)
			_, err = s.Head(t.Context(), key)
			require.ErrorIs(t, err, storage.ErrNotFound)
		})
	}
}

func TestUploadNeedsASize(t *testing.T) {
	s, _ := testStorage(t)
	for _, size := range []int64{0, -1} {
		_, err := s.PresignPut(t.Context(), "test/x.jpg", "image/jpeg", size)
		require.ErrorIs(t, err, storage.ErrNoSize, size)
	}
}

// Range is what lets a video seek (§9.2).
func TestDownloadHonoursRange(t *testing.T) {
	s, _ := testStorage(t)
	key := testKey(t, s)
	up, err := s.PresignPut(t.Context(), key, "image/jpeg", 10)
	require.NoError(t, err)
	require.Equal(t, http.StatusOK, put(t, up, []byte("0123456789")))

	url, err := s.PresignGet(t.Context(), key)
	require.NoError(t, err)
	req, err := http.NewRequestWithContext(t.Context(), http.MethodGet, url, nil)
	require.NoError(t, err)
	req.Header.Set("Range", "bytes=2-5")
	resp, err := http.DefaultClient.Do(req)
	require.NoError(t, err)
	defer func() { _ = resp.Body.Close() }()
	got, err := io.ReadAll(resp.Body)
	require.NoError(t, err)

	assert.Equal(t, http.StatusPartialContent, resp.StatusCode)
	assert.Equal(t, "2345", string(got))
}

// The browser's preflight before a PUT from the app's origin; the bucket's CORS rule is set outside the app.
func TestBrowserMayUploadAndDownload(t *testing.T) {
	s, origin := testStorage(t)
	if origin == "" {
		t.Skip("TEST_S3_ORIGIN not set")
	}
	up, err := s.PresignPut(t.Context(), testKey(t, s), "image/jpeg", 1)
	require.NoError(t, err)
	tests := []struct {
		name   string
		method string
	}{
		{"upload", http.MethodPut},
		{"download", http.MethodGet},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			req, err := http.NewRequestWithContext(t.Context(), http.MethodOptions, up.URL, nil)
			require.NoError(t, err)
			req.Header.Set("Origin", origin)
			req.Header.Set("Access-Control-Request-Method", tt.method)
			req.Header.Set("Access-Control-Request-Headers", "content-type")
			resp, err := http.DefaultClient.Do(req)
			require.NoError(t, err)
			_ = resp.Body.Close()

			assert.Less(t, resp.StatusCode, 300, "a 2xx answer")
			assert.Equal(t, origin, resp.Header.Get("Access-Control-Allow-Origin"))
			assert.Contains(t, strings.ToUpper(resp.Header.Get("Access-Control-Allow-Methods")), tt.method)
			// Without credentials, * allows any header.
			headers := strings.ToLower(resp.Header.Get("Access-Control-Allow-Headers"))
			assert.True(t, headers == "*" || strings.Contains(headers, "content-type"), "allowed headers %q", headers)
		})
	}
}
