package reminder

import (
	"context"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kdelpe/family-hub/internal/database/gen"
)

var (
	ErrNoUser       = errors.New("no such login")
	ErrUnknownToken = errors.New("unknown stop link")
)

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
