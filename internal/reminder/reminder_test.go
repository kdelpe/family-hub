package reminder

import (
	"context"
	"fmt"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"

	"github.com/kdelpe/family-hub/internal/database"
	"github.com/kdelpe/family-hub/internal/mail"
	"github.com/kdelpe/family-hub/internal/mail/mocks"
	"github.com/kdelpe/family-hub/internal/testdb"
)

func TestSendDayMailsEachWantingLoginOnce(t *testing.T) {
	pool := testdb.MigratedPool(t, database.MigrateUp)
	ctx := t.Context()
	now := time.Date(2026, 12, 15, 13, 0, 0, 0, time.UTC) // 8:00 in New York
	darline := addPerson(t, pool, "Darline", "1980-03-02", false)
	addPerson(t, pool, "Mackenson", "1990-12-15", false)
	addPerson(t, pool, "Ghost", "1950-12-15", true)
	exec(t, pool, `INSERT INTO events (title, event_date, event_date_precision) VALUES
		('Family reunion', '2026-12-22', 'day'), ('Too soon', '2026-12-21', 'day'), ('Only a month', '2026-12-22', 'month')`)
	exec(t, pool, `INSERT INTO events (title, event_date, event_date_precision, deleted_at) VALUES ('Gone', '2026-12-22', 'day', now())`)
	exec(t, pool, `INSERT INTO access_requests (full_name, first_name, last_name, email, source) VALUES ('Maya Pluviose', 'Maya', 'Pluviose', 'maya@example.com', 'self')`)
	addUser(t, pool, "darline@example.com", "member", &darline, `true, NULL`)
	addUser(t, pool, "admin@example.com", "admin", nil, `true, NULL`)
	addUser(t, pool, "off@example.com", "member", nil, `false, NULL`)
	addUser(t, pool, "gone@example.com", "member", nil, `true, now()`)
	exec(t, pool, `INSERT INTO users (email) VALUES ('invited@example.com')`)

	mailer := mocks.NewMailer(t)
	sent := map[string]mail.Message{}
	mailer.EXPECT().Send(mock.Anything, mock.Anything).RunAndReturn(func(_ context.Context, m mail.Message) error {
		sent[m.To] = m
		return nil
	})
	r := at8(pool, mailer, now)

	require.NoError(t, r.SendDay(ctx, now))
	require.NoError(t, r.SendDay(ctx, now.Add(time.Hour)))

	require.Len(t, sent, 2)
	assert.Equal(t, "Mackenson’s birthday is today, and Family reunion is a week away", sent["darline@example.com"].Subject)
	assert.Equal(t, "1 access request is waiting, Mackenson’s birthday is today, and Family reunion is a week away", sent["admin@example.com"].Subject)
	assert.Contains(t, sent["darline@example.com"].Body, "Bonjou Darline,")
	assert.NotContains(t, sent["darline@example.com"].Body, "Ghost")
}

func TestSendDayRetriesOnlyTheFailedSends(t *testing.T) {
	pool := testdb.MigratedPool(t, database.MigrateUp)
	ctx := t.Context()
	now := time.Date(2026, 12, 15, 13, 0, 0, 0, time.UTC)
	exec(t, pool, `INSERT INTO persons (first_name, last_name, nickname, birth_date, birth_date_precision)
		VALUES (E'Jean-Robert\n', 'Pluviose', 'Ti Bob', '1970-12-15', 'day')`)
	addUser(t, pool, "a@example.com", "member", nil, `true, NULL`)
	addUser(t, pool, "b@example.com", "member", nil, `true, NULL`)

	mailer := mocks.NewMailer(t)
	var sent []mail.Message
	mailer.EXPECT().Send(mock.Anything, mock.Anything).RunAndReturn(func(_ context.Context, m mail.Message) error {
		sent = append(sent, m)
		if m.To == "b@example.com" && len(sent) <= 2 {
			return fmt.Errorf("%w: smtp down", mail.ErrNotSent)
		}
		return nil
	})
	r := at8(pool, mailer, now)

	require.ErrorIs(t, r.SendDay(ctx, now), errTryAgain)
	require.NoError(t, r.SendDay(ctx, now.Add(retryEvery)))

	require.Len(t, sent, 3)
	assert.Equal(t, []string{"a@example.com", "b@example.com", "b@example.com"}, []string{sent[0].To, sent[1].To, sent[2].To})
	assert.Equal(t, "Ti Bob’s birthday is today", sent[2].Subject)
	assert.Contains(t, sent[2].Body, "  • Jean-Robert Pluviose “Ti Bob”\n")
}

func TestSendDaySkipsALoginChangedSinceTheListWasRead(t *testing.T) {
	pool := testdb.MigratedPool(t, database.MigrateUp)
	now := time.Date(2026, 12, 15, 13, 0, 0, 0, time.UTC)
	addPerson(t, pool, "Mackenson", "1990-12-15", false)
	addUser(t, pool, "a@example.com", "admin", nil, `true, NULL`)
	addUser(t, pool, "b@example.com", "admin", nil, `true, NULL`)
	mailer := mocks.NewMailer(t)
	var sent []string
	mailer.EXPECT().Send(mock.Anything, mock.Anything).RunAndReturn(func(_ context.Context, m mail.Message) error {
		sent = append(sent, m.To)
		exec(t, pool, `UPDATE users SET role = 'member' WHERE email <> $1`, m.To)
		return nil
	})

	require.NoError(t, at8(pool, mailer, now).SendDay(t.Context(), now))

	assert.Len(t, sent, 1)
}

func TestAPanicInARunIsReportedNotRaised(t *testing.T) {
	pool := testdb.MigratedPool(t, database.MigrateUp)
	now := time.Date(2026, 12, 15, 13, 0, 0, 0, time.UTC)
	addPerson(t, pool, "Mackenson", "1990-12-15", false)
	addUser(t, pool, "a@example.com", "member", nil, `true, NULL`)
	mailer := mocks.NewMailer(t)
	mailer.EXPECT().Send(mock.Anything, mock.Anything).RunAndReturn(func(context.Context, mail.Message) error { panic("bad row") })

	err := at8(pool, mailer, now).sendDaySafely(t.Context(), now)

	assert.ErrorContains(t, err, "bad row")
	assert.ErrorIs(t, err, errTryAgain)
}

func TestSendDayStopsWhenTheServerTakesNoMail(t *testing.T) {
	pool := testdb.MigratedPool(t, database.MigrateUp)
	now := time.Date(2026, 12, 15, 13, 0, 0, 0, time.UTC)
	addPerson(t, pool, "Mackenson", "1990-12-15", false)
	addUser(t, pool, "a@example.com", "member", nil, `true, NULL`)
	addUser(t, pool, "b@example.com", "member", nil, `true, NULL`)
	mailer := mocks.NewMailer(t)
	mailer.EXPECT().Send(mock.Anything, mock.Anything).Return(fmt.Errorf("%w: %w: dial", mail.ErrNotSent, mail.ErrServerUnusable)).Once()

	require.ErrorIs(t, at8(pool, mailer, now).SendDay(t.Context(), now), errTryAgain)

	assert.Zero(t, countRows(t, pool, `SELECT count(*) FROM reminder_sends`))
}

func TestSendDayStopsBetweenSendsOnShutdown(t *testing.T) {
	pool := testdb.MigratedPool(t, database.MigrateUp)
	now := time.Date(2026, 12, 15, 13, 0, 0, 0, time.UTC)
	addPerson(t, pool, "Mackenson", "1990-12-15", false)
	addUser(t, pool, "a@example.com", "member", nil, `true, NULL`)
	addUser(t, pool, "b@example.com", "member", nil, `true, NULL`)
	ctx, cancel := context.WithCancel(t.Context())
	mailer := mocks.NewMailer(t)
	mailer.EXPECT().Send(mock.Anything, mock.Anything).RunAndReturn(func(context.Context, mail.Message) error {
		cancel()
		return nil
	}).Once()

	require.ErrorIs(t, at8(pool, mailer, now).SendDay(ctx, now), context.Canceled)

	assert.Equal(t, 1, countRows(t, pool, `SELECT count(*) FROM reminder_sends`))
}

func TestSendDayStopsAtNoon(t *testing.T) {
	pool := testdb.MigratedPool(t, database.MigrateUp)
	addPerson(t, pool, "Mackenson", "1990-12-15", false)
	addUser(t, pool, "a@example.com", "member", nil, `true, NULL`)
	r := at8(pool, mocks.NewMailer(t), time.Date(2026, 12, 15, 17, 0, 0, 0, time.UTC))

	require.ErrorIs(t, r.SendDay(t.Context(), time.Date(2026, 12, 15, 16, 59, 0, 0, time.UTC)), errPastNoon)

	assert.Zero(t, countRows(t, pool, `SELECT count(*) FROM reminder_sends`))
}

func TestSchedule(t *testing.T) {
	tests := []struct {
		name     string
		now      time.Time
		inWindow bool
		wait     time.Duration
	}{
		{name: "before 8 waits for 8", now: at(2026, 12, 15, 6, 30), wait: 90 * time.Minute},
		{name: "at 8 sends, then waits a day", now: at(2026, 12, 15, 8, 0), inWindow: true, wait: 24 * time.Hour},
		{name: "a morning restart still sends", now: at(2026, 12, 15, 11, 59), inWindow: true, wait: 20*time.Hour + time.Minute},
		{name: "from noon the day is skipped", now: at(2026, 12, 15, 12, 0), wait: 20 * time.Hour},
		{name: "the clocks going back still waits for 8", now: at(2026, 11, 1, 0, 0), wait: 9 * time.Hour},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			assert.Equal(t, tt.inWindow, inSendWindow(tt.now))
			assert.Equal(t, tt.wait, untilNextSend(tt.now))
			assert.Equal(t, tt.wait, nextWait(tt.now, false))
		})
	}
}

func TestNextWaitRetriesOwedEmailsUntilNoon(t *testing.T) {
	tests := []struct {
		name string
		now  time.Time
		want time.Duration
	}{
		{name: "in the morning, 15 minutes", now: at(2026, 12, 15, 9, 0), want: retryEvery},
		{name: "a retry would land at noon: wait for tomorrow", now: at(2026, 12, 15, 11, 50), want: 20*time.Hour + 10*time.Minute},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			assert.Equal(t, tt.want, nextWait(tt.now, true))
		})
	}
}

// at8 is a job whose clock reads now, so the noon cutoff doesn't depend on when the tests run.
func at8(pool *pgxpool.Pool, mailer mail.Mailer, now time.Time) *Reminders {
	r := New(pool, mailer, base, eastern)
	r.now = func() time.Time { return now }
	return r
}

func at(y int, m time.Month, d, h, min int) time.Time {
	return time.Date(y, m, d, h, min, 0, 0, eastern)
}

func addPerson(t *testing.T, pool *pgxpool.Pool, first, born string, deceased bool) uuid.UUID {
	t.Helper()
	var id uuid.UUID
	require.NoError(t, pool.QueryRow(t.Context(),
		`INSERT INTO persons (first_name, last_name, birth_date, birth_date_precision, is_deceased) VALUES ($1, 'Pluviose', $2, 'day', $3) RETURNING id`,
		first, born, deceased).Scan(&id))
	return id
}

// addUser adds a login that finished its invite; wantsAndDisabled is "reminder_emails, disabled_at".
func addUser(t *testing.T, pool *pgxpool.Pool, email, role string, personID *uuid.UUID, wantsAndDisabled string) {
	t.Helper()
	exec(t, pool, `INSERT INTO users (email, role, person_id, password_hash, password_changed_at, reminder_emails, disabled_at)
		VALUES ($1, $2, $3, 'x', now(), `+wantsAndDisabled+`)`, email, role, personID)
}

func countRows(t *testing.T, pool *pgxpool.Pool, sql string) int {
	t.Helper()
	var n int
	require.NoError(t, pool.QueryRow(context.Background(), sql).Scan(&n))
	return n
}

func exec(t *testing.T, pool *pgxpool.Pool, sql string, args ...any) {
	t.Helper()
	_, err := pool.Exec(t.Context(), sql, args...)
	require.NoError(t, err)
}
