package reminder

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kdelpe/family-hub/internal/database/gen"
)

var (
	ErrNoUser       = errors.New("no such login")
	ErrUnknownToken = errors.New("unknown stop link")
	ErrBadTimeZone  = errors.New("time_zone must be an IANA time zone, like America/New_York")
)

const maxTimeZoneLength = 64

// Setting is a login's reminder email choice, and the address it goes to.
type Setting struct {
	Email string
	On    bool
}

// Settings reads and changes the reminder email choice (architecture §5.3).
type Settings struct {
	q *gen.Queries
}

func NewSettings(pool *pgxpool.Pool) *Settings {
	return &Settings{q: gen.New(pool)}
}

func (s *Settings) Get(ctx context.Context, userID uuid.UUID) (Setting, error) {
	row, err := s.q.ReminderSetting(ctx, userID)
	if errors.Is(err, pgx.ErrNoRows) {
		return Setting{}, ErrNoUser
	}
	if err != nil {
		return Setting{}, fmt.Errorf("reminder setting: %w", err)
	}
	return Setting{Email: row.Email, On: row.ReminderEmails}, nil
}

func (s *Settings) Set(ctx context.Context, userID uuid.UUID, on bool) (Setting, error) {
	row, err := s.q.SetReminderEmails(ctx, gen.SetReminderEmailsParams{ID: userID, ReminderEmails: on})
	if errors.Is(err, pgx.ErrNoRows) {
		return Setting{}, ErrNoUser
	}
	if err != nil {
		return Setting{}, fmt.Errorf("set reminder emails: %w", err)
	}
	return Setting{Email: row.Email, On: row.ReminderEmails}, nil
}

func (s *Settings) Stop(ctx context.Context, token uuid.UUID) error {
	n, err := s.q.StopReminderEmails(ctx, token)
	if err != nil {
		return fmt.Errorf("stop reminder emails: %w", err)
	}
	if n == 0 {
		return ErrUnknownToken
	}
	return nil
}

// SetTimeZone keeps the zone a login's device reports, which sets when their reminder email goes out. A name this
// server can't load is refused, so the job never falls back for a zone it was given.
func (s *Settings) SetTimeZone(ctx context.Context, userID uuid.UUID, name string) error {
	// LoadLocation also takes "Local", which would follow the server's own setting, as config.LoadTimezone refuses.
	if name == "" || strings.EqualFold(name, "Local") || len(name) > maxTimeZoneLength {
		return ErrBadTimeZone
	}
	if _, err := time.LoadLocation(name); err != nil {
		return ErrBadTimeZone
	}
	logins, err := s.q.SetTimeZone(ctx, gen.SetTimeZoneParams{UserID: userID, TimeZone: &name})
	if err != nil {
		return fmt.Errorf("set time zone: %w", err)
	}
	if logins == 0 {
		return ErrNoUser
	}
	return nil
}
