package media

import (
	"context"
	"encoding/json"
	"errors"
	"maps"
	"slices"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/kdelpe/family-hub/internal/storage"
)

func TestCleanup(t *testing.T) {
	svc, pool, admin := newService(t)
	body := []byte("photo")
	upload := func(confirm bool, display bool) uuid.UUID {
		in := UploadInput{MimeType: "image/jpeg", SizeBytes: int64(len(body))}
		if display {
			in.DisplaySizeBytes = new(int64(len(body)))
		}
		up, err := svc.CreateUpload(t.Context(), admin, in)
		require.NoError(t, err)
		cleanUp(t, svc, pool, up.MediaID)
		put(t, up.Original, body)
		if up.Display != nil {
			put(t, *up.Display, body)
		}
		if confirm {
			_, err := svc.Confirm(t.Context(), admin, up.MediaID, ConfirmInput{})
			require.NoError(t, err)
		}
		return up.MediaID
	}
	age := func(id uuid.UUID, column, ago string) {
		_, err := pool.Exec(t.Context(), `UPDATE media SET `+column+` = now() - $2::interval WHERE id = $1`, id, ago)
		require.NoError(t, err)
	}

	abandoned := upload(false, true)
	age(abandoned, "created_at", "25 hours")
	recent := upload(false, false)
	age(recent, "created_at", "23 hours")
	oldReady := upload(true, false)
	age(oldReady, "created_at", "40 days")
	deleted := upload(true, true)
	age(deleted, "created_at", "2 hours")
	age(deleted, "deleted_at", "1 minute")
	justUploaded := upload(true, false)
	age(justUploaded, "deleted_at", "1 minute")
	keys := objectKeys(t, pool)

	require.NoError(t, NewCleanup(pool, svc.store).clean(t.Context()))

	tests := []struct {
		name       string
		id         uuid.UUID
		wantStatus string
	}{
		{"an upload abandoned for a day is gone, with both objects", abandoned, ""},
		{"a recent upload still pending stays", recent, "pending"},
		{"a ready photo stays, however old", oldReady, "ready"},
		{"a deleted photo is gone, with both objects", deleted, ""},
		{"one deleted while its upload link may still work waits", justUploaded, "ready"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			assert.Equal(t, tt.wantStatus, statusOf(t, pool, tt.id))
			for _, key := range keys[tt.id] {
				_, err := svc.store.Head(t.Context(), key)
				if tt.wantStatus == "" {
					assert.ErrorIs(t, err, storage.ErrNotFound, key)
				} else {
					assert.NoError(t, err, key)
				}
			}
		})
	}
}

// A bucket that refuses deletes: the row stays, so the next run tries again.
type refusingStore struct {
	storage.Storage
	tries *int
}

func (s refusingStore) Delete(context.Context, string) error {
	*s.tries++
	return errors.New("bucket unreachable")
}

func TestCleanupKeepsTheRowsWhenTheBucketRefuses(t *testing.T) {
	svc, pool, admin := newService(t)
	var ids []uuid.UUID
	for range 3 {
		// With a display copy, so each row has two objects to try.
		up, err := svc.CreateUpload(t.Context(), admin, UploadInput{MimeType: "image/jpeg", SizeBytes: 5, DisplaySizeBytes: new(int64(5))})
		require.NoError(t, err)
		_, err = pool.Exec(t.Context(), `UPDATE media SET created_at = now() - interval '25 hours' WHERE id = $1`, up.MediaID)
		require.NoError(t, err)
		ids = append(ids, up.MediaID)
	}

	var tries int
	err := NewCleanup(pool, refusingStore{svc.store, &tries}).clean(t.Context())

	require.ErrorContains(t, err, "bucket unreachable")
	assert.Equal(t, 1, tries, "it stops at the first refusal, display copy included")
	for _, id := range ids {
		assert.Equal(t, "failed", statusOf(t, pool, id), "kept for the next run")
	}
}

func statusOf(t *testing.T, pool *pgxpool.Pool, id uuid.UUID) string {
	t.Helper()
	var status string
	err := pool.QueryRow(t.Context(), `SELECT status FROM media WHERE id = $1`, id).Scan(&status)
	if err != nil {
		return ""
	}
	return status
}

func objectKeys(t *testing.T, pool *pgxpool.Pool) map[uuid.UUID][]string {
	t.Helper()
	rows, err := pool.Query(t.Context(), `SELECT id, storage_key, variants FROM media`)
	require.NoError(t, err)
	defer rows.Close()
	keys := map[uuid.UUID][]string{}
	for rows.Next() {
		var id uuid.UUID
		var key string
		var variants []byte
		require.NoError(t, rows.Scan(&id, &key, &variants))
		byName := map[string]string{}
		require.NoError(t, json.Unmarshal(variants, &byName))
		keys[id] = append([]string{key}, slices.Collect(maps.Values(byName))...)
	}
	require.NoError(t, rows.Err())
	return keys
}
