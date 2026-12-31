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

// ErrEventNotFound is a missing or deleted event's album.
var ErrEventNotFound = errors.New("event not found")

// AlbumItem is one photo or video of an event, with a link to its display copy that works for an hour.
type AlbumItem struct {
	Media
	URL string
}

// Patch changes only what's set; a nil caption clears it, and PersonIDs replaces everyone tagged.
type Patch struct {
	Caption   family.Opt[*string]
	PersonIDs family.Opt[[]uuid.UUID]
}

// Album lists an event's photos and videos, oldest first, each with its link, so the page needs one request.
func (s *Service) Album(ctx context.Context, eventID uuid.UUID) ([]AlbumItem, error) {
	var rows []gen.ListEventMediaRow
	tagged := map[uuid.UUID][]Person{}
	err := s.read(ctx, func(q *gen.Queries) error {
		exists, err := q.EventExists(ctx, eventID)
		if err != nil {
			return fmt.Errorf("event exists: %w", err)
		}
		if !exists {
			return ErrEventNotFound
		}
		if rows, err = q.ListEventMedia(ctx, &eventID); err != nil {
			return fmt.Errorf("list event media: %w", err)
		}
		tags, err := q.ListEventMediaTags(ctx, &eventID)
		if err != nil {
			return fmt.Errorf("list event media tags: %w", err)
		}
		for _, t := range tags {
			tagged[t.MediaID] = append(tagged[t.MediaID], Person{ID: t.ID, FirstName: t.FirstName, LastName: t.LastName, Nickname: t.Nickname})
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	items := make([]AlbumItem, 0, len(rows))
	for _, row := range rows {
		url, hasDisplay, err := s.displayURL(ctx, row.StorageKey, row.Variants)
		if err != nil {
			return nil, err
		}
		people := tagged[row.ID]
		if people == nil {
			people = []Person{}
		}
		items = append(items, AlbumItem{URL: url, Media: toMedia(row.ID, row.EventID, row.Kind, row.MimeType, row.SizeBytes, row.Caption, row.Width, row.Height, hasDisplay, people, row.CreatedAt)})
	}
	return items, nil
}

// displayURL links the display copy when there is one, else the original.
func (s *Service) displayURL(ctx context.Context, original string, variants []byte) (string, bool, error) {
	key := original
	display := variantKey(variants, displayVariant)
	if display != "" {
		key = display
	}
	url, err := s.store.PresignGet(ctx, key)
	if err != nil {
		return "", false, fmt.Errorf("presign %s: %w", key, err)
	}
	return url, display != "", nil
}

// Cover is an event's first photo or video, with its link for an hour, how many of each its album holds and who's tagged in it.
type Cover struct {
	EventID uuid.UUID
	Kind    string
	URL     string
	Photos  int64
	Videos  int64
	People  []Person
}

// Covers gives every event with photos its cover and count at once, for the Events page; events without any are left out.
func (s *Service) Covers(ctx context.Context) ([]Cover, error) {
	var rows []gen.ListEventCoversRow
	tagged := map[uuid.UUID][]Person{}
	err := s.read(ctx, func(q *gen.Queries) error {
		var err error
		if rows, err = q.ListEventCovers(ctx); err != nil {
			return fmt.Errorf("list event covers: %w", err)
		}
		tags, err := q.ListEventCoverTags(ctx)
		if err != nil {
			return fmt.Errorf("list event cover tags: %w", err)
		}
		for _, t := range tags {
			tagged[t.EventID] = append(tagged[t.EventID], Person{ID: t.ID, FirstName: t.FirstName, LastName: t.LastName, Nickname: t.Nickname})
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	covers := make([]Cover, 0, len(rows))
	for _, row := range rows {
		url, _, err := s.displayURL(ctx, row.StorageKey, row.Variants)
		if err != nil {
			return nil, err
		}
		people := tagged[row.EventID]
		if people == nil {
			people = []Person{}
		}
		covers = append(covers, Cover{EventID: row.EventID, Kind: row.Kind, URL: url, Photos: row.PhotoCount, Videos: row.VideoCount, People: people})
	}
	return covers, nil
}

// Update changes an event photo's caption or who's in it.
func (s *Service) Update(ctx context.Context, id uuid.UUID, patch Patch) (Media, error) {
	in := ConfirmInput{}
	if patch.Caption.Set {
		in.Caption = patch.Caption.Value
	}
	if patch.PersonIDs.Set {
		in.PersonIDs = patch.PersonIDs.Value
	}
	var media Media
	err := s.write(ctx, "update media", func(q *gen.Queries) error {
		// Locked first, so a missing photo or a profile picture is not found whatever was sent.
		if err := lockEventMedia(ctx, q, id); err != nil {
			return err
		}
		in, err := normalizeConfirm(in)
		if err != nil {
			return err
		}
		if patch.Caption.Set {
			if err := q.SetMediaCaption(ctx, gen.SetMediaCaptionParams{ID: id, Caption: in.Caption}); err != nil {
				return fmt.Errorf("set caption: %w", err)
			}
		}
		if patch.PersonIDs.Set {
			if err := q.ClearMediaTags(ctx, id); err != nil {
				return fmt.Errorf("clear tags: %w", err)
			}
			if err := tag(ctx, q, id, in.PersonIDs); err != nil {
				return err
			}
		}
		media, err = get(ctx, q, id)
		return err
	})
	if err != nil {
		return Media{}, err
	}
	return media, nil
}

// Delete takes a photo out of its event's album; its bucket objects go at a cleanup within about two hours (§9.3).
func (s *Service) Delete(ctx context.Context, id uuid.UUID) error {
	return s.write(ctx, "delete media", func(q *gen.Queries) error {
		if err := lockEventMedia(ctx, q, id); err != nil {
			return err
		}
		if err := q.SoftDeleteMedia(ctx, id); err != nil {
			return fmt.Errorf("soft delete media: %w", err)
		}
		return nil
	})
}

func lockEventMedia(ctx context.Context, q *gen.Queries, id uuid.UUID) error {
	_, err := q.LockEventMedia(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrNotFound
	}
	if err != nil {
		return fmt.Errorf("lock media: %w", err)
	}
	return nil
}

// tag adds people to a photo once each is checked to be in the tree, and held there until commit.
func tag(ctx context.Context, q *gen.Queries, id uuid.UUID, people []uuid.UUID) error {
	if len(people) == 0 {
		return nil
	}
	found, err := q.LockPersonsToTag(ctx, people)
	if err != nil {
		return fmt.Errorf("lock people to tag: %w", err)
	}
	if len(found) != len(people) {
		return fmt.Errorf("%w: someone tagged isn't in the tree", ErrInvalid)
	}
	if err := q.AddMediaTags(ctx, gen.AddMediaTagsParams{MediaID: id, PersonIds: people}); err != nil {
		return fmt.Errorf("tag media: %w", err)
	}
	return nil
}
