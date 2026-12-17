// Package media holds photos (and, later, videos): the browser uploads to the bucket with a presigned link, then
// confirms, and the server checks what arrived before anyone sees it (architecture §9).
package media

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kdelpe/family-hub/internal/auth"
	"github.com/kdelpe/family-hub/internal/database/gen"
	"github.com/kdelpe/family-hub/internal/storage"
)

const (
	maxFilenameLength = 255
	maxCaptionLength  = 2000
	maxPeople         = 100
	maxDimension      = 100_000
	// The browser's display copy is a JPEG of about 2048 px (§9.1), a few MB at most.
	maxDisplayBytes = 20 << 20
	displayVariant  = "display"
	originalVariant = "original"
)

var (
	ErrNotFound    = errors.New("media not found")
	ErrInvalid     = errors.New("invalid media")
	ErrNotUploaded = errors.New("the upload hasn't arrived in full")
)

// The file extension comes from the type, never from the filename. HEIC, TIFF and video wait for the Phase 6 worker.
var photoExtensions = map[string]string{"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}

type Service struct {
	pool        *pgxpool.Pool
	store       storage.Storage
	maxUpload   int64
	maxAvatar   int64
	lockTimeout time.Duration
}

func NewService(pool *pgxpool.Pool, store storage.Storage, maxUploadBytes int64) *Service {
	return &Service{pool: pool, store: store, maxUpload: maxUploadBytes, maxAvatar: maxAvatarBytes, lockTimeout: auth.LockTimeout}
}

// UploadInput describes a photo about to be uploaded. DisplaySizeBytes is the browser-made display copy, if any.
type UploadInput struct {
	Filename         string
	MimeType         string
	SizeBytes        int64
	DisplaySizeBytes *int64
	EventID          *uuid.UUID
}

// Upload is where the browser puts the photo, and its display copy when one was asked for.
type Upload struct {
	MediaID  uuid.UUID
	Original storage.Upload
	Display  *storage.Upload
}

// ConfirmInput is what the uploader adds once the bytes are in. Width and height are measured by the browser.
type ConfirmInput struct {
	Caption   *string
	PersonIDs []uuid.UUID
	Width     *int32
	Height    *int32
}

type Media struct {
	ID         uuid.UUID
	EventID    *uuid.UUID
	Kind       string
	MimeType   string
	SizeBytes  int64
	Caption    *string
	Width      *int32
	Height     *int32
	HasDisplay bool
	People     []Person
	CreatedAt  time.Time
}

// Person is someone tagged: a name only, so a photo never shows a date or contact the viewer couldn't see.
type Person struct {
	ID        uuid.UUID
	FirstName string
	LastName  *string
	Nickname  *string
}

// CreateUpload signs an upload. Event photos are admin-only for now (the router checks); profile pictures go
// through CreateAvatarUpload, which checks whose they are.
func (s *Service) CreateUpload(ctx context.Context, uploaderID uuid.UUID, in UploadInput) (Upload, error) {
	ext, err := s.checkUpload(in)
	if err != nil {
		return Upload{}, err
	}
	id, err := uuid.NewV7()
	if err != nil {
		return Upload{}, fmt.Errorf("new media id: %w", err)
	}
	folder := fmt.Sprintf("media/%d/%s/", time.Now().UTC().Year(), id)
	up := Upload{MediaID: id}
	if up.Original, err = s.store.PresignPut(ctx, folder+"original."+ext, in.MimeType, in.SizeBytes); err != nil {
		return Upload{}, err
	}
	variants := map[string]string{}
	if in.DisplaySizeBytes != nil {
		variants[displayVariant] = folder + "display.jpg"
		display, err := s.store.PresignPut(ctx, variants[displayVariant], "image/jpeg", *in.DisplaySizeBytes)
		if err != nil {
			return Upload{}, err
		}
		up.Display = &display
	}
	variantsJSON, err := json.Marshal(variants)
	if err != nil {
		return Upload{}, fmt.Errorf("encode variants: %w", err)
	}
	var filename *string
	if name := strings.TrimSpace(in.Filename); name != "" {
		filename = &name
	}
	err = s.write(ctx, "create upload", func(q *gen.Queries) error {
		if in.EventID != nil {
			exists, err := q.EventExists(ctx, *in.EventID)
			if err != nil {
				return fmt.Errorf("check event: %w", err)
			}
			if !exists {
				return fmt.Errorf("%w: that event isn't there", ErrInvalid)
			}
		}
		return q.CreateMedia(ctx, gen.CreateMediaParams{
			ID: id, EventID: in.EventID, UploaderID: &uploaderID, Kind: "photo", StorageKey: folder + "original." + ext,
			OriginalFilename: filename, MimeType: in.MimeType, SizeBytes: in.SizeBytes,
			DisplaySizeBytes: in.DisplaySizeBytes, Variants: variantsJSON,
		})
	})
	if err != nil {
		return Upload{}, err
	}
	return up, nil
}

func (s *Service) checkUpload(in UploadInput) (string, error) {
	ext, ok := photoExtensions[in.MimeType]
	switch {
	case in.MimeType == "image/heic" || in.MimeType == "image/heif":
		return "", fmt.Errorf("%w: HEIC photos can't be shown yet; choose a JPEG, PNG or WebP", ErrInvalid)
	case !ok:
		return "", fmt.Errorf("%w: only JPEG, PNG and WebP photos can be added", ErrInvalid)
	case in.SizeBytes <= 0 || in.SizeBytes > s.maxUpload:
		return "", fmt.Errorf("%w: a photo must be 1 to %d bytes", ErrInvalid, s.maxUpload)
	case in.DisplaySizeBytes != nil && (*in.DisplaySizeBytes <= 0 || *in.DisplaySizeBytes > min(maxDisplayBytes, s.maxUpload)):
		return "", fmt.Errorf("%w: the display copy must be 1 to %d bytes", ErrInvalid, min(maxDisplayBytes, s.maxUpload))
	}
	return ext, checkText("file name", strings.TrimSpace(in.Filename), maxFilenameLength, false)
}

// checkText refuses what Postgres can't store (NUL) and, on one line, any line break or control character.
func checkText(name, value string, maxLength int, multiline bool) error {
	if !utf8.ValidString(value) || strings.ContainsRune(value, 0) || (!multiline && strings.ContainsFunc(value, breaksLine)) {
		return fmt.Errorf("%w: the %s contains a character that isn't allowed", ErrInvalid, name)
	}
	if utf8.RuneCountInString(value) > maxLength {
		return fmt.Errorf("%w: the %s is longer than %d characters", ErrInvalid, name, maxLength)
	}
	return nil
}

// breaksLine is a control character or Unicode's own line and paragraph separators, which IsControl leaves out.
func breaksLine(r rune) bool {
	return unicode.IsControl(r) || r == '\u2028' || r == '\u2029'
}

// Confirm checks the bucket holds exactly what was signed for, then shows the photo. Only its uploader confirms.
func (s *Service) Confirm(ctx context.Context, uploaderID, id uuid.UUID, in ConfirmInput) (Media, error) {
	return s.confirm(ctx, uploaderID, id, in, nil)
}

// confirm runs then, if given, in the same transaction once the photo is locked and before it's marked ready.
func (s *Service) confirm(ctx context.Context, uploaderID, id uuid.UUID, in ConfirmInput, then func(q *gen.Queries, pending gen.LockPendingMediaRow) error) (Media, error) {
	row, err := gen.New(s.pool).GetPendingMedia(ctx, id)
	// Anyone else's is not found, whatever they send.
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && (row.UploaderID == nil || *row.UploaderID != uploaderID)) {
		return Media{}, ErrNotFound
	}
	if err != nil {
		return Media{}, fmt.Errorf("get pending media: %w", err)
	}
	if in, err = normalizeConfirm(in); err != nil {
		return Media{}, err
	}
	// Outside the transaction: no lock waits on the bucket.
	if err := s.arrived(ctx, row.StorageKey, row.SizeBytes); err != nil {
		return Media{}, err
	}
	if key := variantKey(row.Variants, displayVariant); key != "" && row.DisplaySizeBytes != nil {
		if err := s.arrived(ctx, key, *row.DisplaySizeBytes); err != nil {
			return Media{}, err
		}
	}
	var media Media
	err = s.write(ctx, "confirm media", func(q *gen.Queries) error {
		pending, err := q.LockPendingMedia(ctx, gen.LockPendingMediaParams{ID: id, UploaderID: &uploaderID})
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return fmt.Errorf("lock pending media: %w", err)
		}
		if pending.EventID != nil {
			if _, err := q.LockEventForMedia(ctx, *pending.EventID); errors.Is(err, pgx.ErrNoRows) {
				return fmt.Errorf("%w: that event was deleted", ErrInvalid)
			} else if err != nil {
				return fmt.Errorf("lock event: %w", err)
			}
		}
		if then != nil {
			if err := then(q, pending); err != nil {
				return err
			}
		}
		if len(in.PersonIDs) > 0 {
			found, err := q.LockPersonsToTag(ctx, in.PersonIDs)
			if err != nil {
				return fmt.Errorf("lock people to tag: %w", err)
			}
			if len(found) != len(in.PersonIDs) {
				return fmt.Errorf("%w: someone tagged isn't in the tree", ErrInvalid)
			}
		}
		err = q.ConfirmMedia(ctx, gen.ConfirmMediaParams{ID: id, Caption: in.Caption, Width: in.Width, Height: in.Height})
		if err != nil {
			return fmt.Errorf("confirm media: %w", err)
		}
		if len(in.PersonIDs) > 0 {
			if err := q.AddMediaTags(ctx, gen.AddMediaTagsParams{MediaID: id, PersonIds: in.PersonIDs}); err != nil {
				return fmt.Errorf("tag media: %w", err)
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

func (s *Service) arrived(ctx context.Context, key string, size int64) error {
	obj, err := s.store.Head(ctx, key)
	switch {
	case errors.Is(err, storage.ErrNotFound):
		return ErrNotUploaded
	case err != nil:
		return err
	case obj.Size != size:
		return ErrNotUploaded
	}
	return nil
}

func normalizeConfirm(in ConfirmInput) (ConfirmInput, error) {
	if in.Caption != nil {
		caption := strings.TrimSpace(*in.Caption)
		if err := checkText("caption", caption, maxCaptionLength, true); err != nil {
			return in, err
		}
		in.Caption = &caption
		if caption == "" {
			in.Caption = nil
		}
	}
	for _, d := range []*int32{in.Width, in.Height} {
		if d != nil && (*d <= 0 || *d > maxDimension) {
			return in, fmt.Errorf("%w: width and height must be 1 to %d pixels", ErrInvalid, maxDimension)
		}
	}
	people := slices.Clone(in.PersonIDs)
	slices.SortFunc(people, func(a, b uuid.UUID) int { return bytes.Compare(a[:], b[:]) })
	in.PersonIDs = slices.Compact(people)
	if len(in.PersonIDs) > maxPeople {
		return in, fmt.Errorf("%w: at most %d people can be tagged", ErrInvalid, maxPeople)
	}
	return in, nil
}

func (s *Service) Get(ctx context.Context, id uuid.UUID) (Media, error) {
	var media Media
	err := s.read(ctx, func(q *gen.Queries) error {
		var err error
		media, err = get(ctx, q, id)
		return err
	})
	if err != nil {
		return Media{}, err
	}
	return media, nil
}

// URL signs a short-lived download of the original or the display copy; display falls back to the original.
func (s *Service) URL(ctx context.Context, id uuid.UUID, variant string) (string, error) {
	if variant != originalVariant && variant != displayVariant {
		return "", fmt.Errorf("%w: variant must be original or display", ErrInvalid)
	}
	row, err := gen.New(s.pool).GetMedia(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrNotFound
	}
	if err != nil {
		return "", fmt.Errorf("get media: %w", err)
	}
	key := row.StorageKey
	if variant == displayVariant {
		if display := variantKey(row.Variants, displayVariant); display != "" {
			key = display
		}
	}
	return s.store.PresignGet(ctx, key)
}

func get(ctx context.Context, q *gen.Queries, id uuid.UUID) (Media, error) {
	row, err := q.GetMedia(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return Media{}, ErrNotFound
	}
	if err != nil {
		return Media{}, fmt.Errorf("get media: %w", err)
	}
	tags, err := q.ListMediaTags(ctx, id)
	if err != nil {
		return Media{}, fmt.Errorf("list media tags: %w", err)
	}
	people := make([]Person, 0, len(tags))
	for _, t := range tags {
		people = append(people, Person(t))
	}
	return Media{
		ID: row.ID, EventID: row.EventID, Kind: row.Kind, MimeType: row.MimeType, SizeBytes: row.SizeBytes,
		Caption: row.Caption, Width: row.Width, Height: row.Height, HasDisplay: variantKey(row.Variants, displayVariant) != "",
		People: people, CreatedAt: row.CreatedAt,
	}, nil
}

func variantKey(variants []byte, name string) string {
	var keys map[string]string
	if json.Unmarshal(variants, &keys) != nil {
		return ""
	}
	return keys[name]
}

// write runs fn in a transaction whose lock waits give up after lockTimeout with ErrBusy.
func (s *Service) write(ctx context.Context, what string, fn func(q *gen.Queries) error) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin %s: %w", what, err)
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if err := auth.SetLockTimeout(ctx, tx, s.lockTimeout); err != nil {
		return err
	}
	if err := fn(gen.New(tx)); err != nil {
		return auth.BusyIfContended(err)
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit %s: %w", what, err)
	}
	return nil
}

// read runs fn on one snapshot, so a photo and its tags come from the same moment.
func (s *Service) read(ctx context.Context, fn func(q *gen.Queries) error) error {
	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		return fmt.Errorf("begin get media: %w", err)
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if err := fn(gen.New(tx)); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit get media: %w", err)
	}
	return nil
}
