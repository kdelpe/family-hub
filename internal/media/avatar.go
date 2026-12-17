package media

import (
	"context"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/kdelpe/family-hub/internal/database/gen"
	"github.com/kdelpe/family-hub/internal/family"
)

// ErrForbidden: only admins change someone else's picture; anyone may change their own (§4).
var ErrForbidden = errors.New("you can only change your own picture")

// A square crop of about 512 px is well under this; it keeps a picture shown on every page small.
const maxAvatarBytes = 5 << 20

// AvatarInput is the browser's square crop of the picked photo (about 512 px, §9.5).
type AvatarInput struct {
	MimeType  string
	SizeBytes int64
}

// CreateAvatarUpload signs the upload of a new picture for personID. Nothing changes until SetAvatar.
func (s *Service) CreateAvatarUpload(ctx context.Context, viewer family.Viewer, personID uuid.UUID, in AvatarInput) (Upload, error) {
	if !mayChange(viewer, personID) {
		return Upload{}, ErrForbidden
	}
	if in.SizeBytes > maxAvatarBytes {
		return Upload{}, fmt.Errorf("%w: a picture is at most %d MB", ErrInvalid, maxAvatarBytes>>20)
	}
	return s.CreateUpload(ctx, viewer.UserID, UploadInput{MimeType: in.MimeType, SizeBytes: in.SizeBytes})
}

// SetAvatar confirms the uploaded picture and makes it personID's; the one it replaces is soft-deleted.
func (s *Service) SetAvatar(ctx context.Context, viewer family.Viewer, personID, mediaID uuid.UUID, width, height *int32) error {
	if !mayChange(viewer, personID) {
		return ErrForbidden
	}
	_, err := s.confirm(ctx, viewer.UserID, mediaID, ConfirmInput{Width: width, Height: height}, func(q *gen.Queries, eventID *uuid.UUID) error {
		// An event photo stays the album's: replacing the picture later would delete it from there.
		if eventID != nil {
			return fmt.Errorf("%w: that photo belongs to an event", ErrInvalid)
		}
		return replaceAvatar(ctx, q, personID, &mediaID)
	})
	return err
}

func (s *Service) RemoveAvatar(ctx context.Context, viewer family.Viewer, personID uuid.UUID) error {
	if !mayChange(viewer, personID) {
		return ErrForbidden
	}
	return s.write(ctx, "remove avatar", func(q *gen.Queries) error {
		return replaceAvatar(ctx, q, personID, nil)
	})
}

func replaceAvatar(ctx context.Context, q *gen.Queries, personID uuid.UUID, mediaID *uuid.UUID) error {
	old, err := q.LockPersonAvatar(ctx, personID)
	if errors.Is(err, pgx.ErrNoRows) {
		return family.ErrPersonNotFound
	}
	if err != nil {
		return fmt.Errorf("lock person: %w", err)
	}
	if err := q.SetPersonAvatar(ctx, gen.SetPersonAvatarParams{ID: personID, MediaID: mediaID}); err != nil {
		return fmt.Errorf("set avatar: %w", err)
	}
	if old != nil {
		if err := q.SoftDeleteMedia(ctx, *old); err != nil {
			return fmt.Errorf("delete old avatar: %w", err)
		}
	}
	return nil
}

func mayChange(viewer family.Viewer, personID uuid.UUID) bool {
	return viewer.IsAdmin || (viewer.PersonID != nil && *viewer.PersonID == personID)
}
