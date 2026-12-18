package media

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"slices"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/rs/zerolog"

	"github.com/kdelpe/family-hub/internal/database/gen"
	"github.com/kdelpe/family-hub/internal/storage"
)

const (
	cleanupInterval = time.Hour
	// Far past the upload link's 15 minutes, so nobody is still sending one.
	abandonedAfter = 24 * time.Hour
	// Past the upload link's 15 minutes, so a replayed upload can't recreate an object after its row is gone.
	purgeAfterUpload = time.Hour
	purgeBatch       = 100
)

// Cleanup fails uploads never confirmed and removes failed and deleted photos from the bucket (§9.3).
type Cleanup struct {
	q     *gen.Queries
	store storage.Storage
	now   func() time.Time
}

func NewCleanup(pool *pgxpool.Pool, store storage.Storage) *Cleanup {
	return &Cleanup{q: gen.New(pool), store: store, now: time.Now}
}

// Run cleans once at start too: restarts within the hour (a release day's deploys) would otherwise put it off each time.
func (c *Cleanup) Run(ctx context.Context) {
	ticker := time.NewTicker(cleanupInterval)
	defer ticker.Stop()
	for {
		if err := c.clean(ctx); err != nil && ctx.Err() == nil {
			zerolog.Ctx(ctx).Warn().Err(err).Msg("media cleanup")
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

// clean purges what it can; a photo whose objects couldn't be deleted keeps its row, so the next run tries again.
// It stops at the first bucket error: when the bucket is down, every other row would only fail the same way.
func (c *Cleanup) clean(ctx context.Context) error {
	now := c.now()
	var errs []error
	if _, err := c.q.MarkAbandonedUploads(ctx, now.Add(-abandonedAfter)); err != nil {
		errs = append(errs, fmt.Errorf("mark abandoned uploads: %w", err))
	}
	uploadedBefore := now.Add(-purgeAfterUpload)
	rows, err := c.q.MediaToPurge(ctx, gen.MediaToPurgeParams{UploadedBefore: uploadedBefore, MaxRows: purgeBatch})
	if err != nil {
		return errors.Join(append(errs, fmt.Errorf("list media to purge: %w", err))...)
	}
	for _, row := range rows {
		variants := map[string]string{}
		// Only this row can't be purged, so the others go on.
		if err := json.Unmarshal(row.Variants, &variants); err != nil {
			errs = append(errs, fmt.Errorf("purge media %s: read variants: %w", row.ID, err))
			continue
		}
		if err := c.deleteObjects(ctx, row.StorageKey, variants); err != nil {
			errs = append(errs, fmt.Errorf("purge media %s: %w", row.ID, err))
			break
		}
		if err := c.q.PurgeMedia(ctx, gen.PurgeMediaParams{ID: row.ID, UploadedBefore: uploadedBefore}); err != nil {
			errs = append(errs, fmt.Errorf("purge media %s: %w", row.ID, err))
		}
	}
	return errors.Join(errs...)
}

// Deleting a key that isn't there succeeds, so an upload that never arrived is no error.
func (c *Cleanup) deleteObjects(ctx context.Context, original string, variants map[string]string) error {
	for _, key := range append([]string{original}, slices.Collect(maps.Values(variants))...) {
		if err := c.store.Delete(ctx, key); err != nil {
			return err
		}
	}
	return nil
}
