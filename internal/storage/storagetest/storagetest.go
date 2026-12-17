// Package storagetest reaches the test bucket for integration tests, as testdb does the test database.
package storagetest

import (
	"os"
	"testing"

	"github.com/kdelpe/family-hub/internal/storage"
)

// New returns the bucket TEST_S3_* names (the local Garage via `make test`; a Lightsail bucket can be named the same
// way), skipping the test without it, except in CI where it must be set.
func New(t testing.TB) *storage.S3 {
	t.Helper()
	bucket := os.Getenv("TEST_S3_BUCKET")
	if bucket == "" {
		if os.Getenv("CI") != "" {
			t.Fatal("TEST_S3_BUCKET must be set in CI")
		}
		t.Skip("TEST_S3_BUCKET not set; run `make up` and `make test`")
	}
	return storage.NewS3(storage.Config{
		Endpoint: os.Getenv("TEST_S3_ENDPOINT"), Region: os.Getenv("TEST_S3_REGION"), Bucket: bucket,
		AccessKeyID: os.Getenv("TEST_S3_ACCESS_KEY_ID"), SecretAccessKey: os.Getenv("TEST_S3_SECRET_ACCESS_KEY"),
		PathStyle: os.Getenv("TEST_S3_PATH_STYLE") == "true",
	})
}

// Origin is the page origin the test bucket's CORS rule allows; empty when not set.
func Origin() string {
	return os.Getenv("TEST_S3_ORIGIN")
}
