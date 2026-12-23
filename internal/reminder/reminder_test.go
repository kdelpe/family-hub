package reminder

import (
	"context"
	"fmt"
	"strings"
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

func TestSendDueMailsEachWantingLoginOnce(t *testing.T) {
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

	require.NoError(t, r.SendDue(ctx, now))
	require.NoError(t, r.SendDue(ctx, now.Add(time.Hour)))

	require.Len(t, sent, 2)
	assert.Equal(t, "Mackenson’s birthday is today, and Family reunion is a week away", sent["darline@example.com"].Subject)
	assert.Equal(t, "1 access request is waiting, Mackenson’s birthday is today, and Family reunion is a week away", sent["admin@example.com"].Subject)
	assert.Contains(t, sent["darline@example.com"].Body, "Bonjou Darline,")
	assert.NotContains(t, sent["darline@example.com"].Body, "Ghost")
}

func TestSendDueRetriesOnlyTheFailedSends(t *testing.T) {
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

	require.ErrorIs(t, r.SendDue(ctx, now), errTryAgain)
	require.NoError(t, r.SendDue(ctx, now.Add(checkEvery)))

	require.Len(t, sent, 3)
	assert.Equal(t, []string{"a@example.com", "b@example.com", "b@example.com"}, []string{sent[0].To, sent[1].To, sent[2].To})
	assert.Equal(t, "Ti Bob’s birthday is today", sent[2].Subject)
	assert.Contains(t, sent[2].Body, "  • Jean-Robert Pluviose “Ti Bob”\n")
}

func TestSendDueSkipsALoginChangedSinceTheListWasRead(t *testing.T) {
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

	require.NoError(t, at8(pool, mailer, now).SendDue(t.Context(), now))

	assert.Len(t, sent, 1)
}

func TestAPanicInARunIsReportedNotRaised(t *testing.T) {
	pool := testdb.MigratedPool(t, database.MigrateUp)
	now := time.Date(2026, 12, 15, 13, 0, 0, 0, time.UTC)
	addPerson(t, pool, "Mackenson", "1990-12-15", false)
	addUser(t, pool, "a@example.com", "member", nil, `true, NULL`)
	mailer := mocks.NewMailer(t)
	mailer.EXPECT().Send(mock.Anything, mock.Anything).RunAndReturn(func(context.Context, mail.Message) error { panic("bad row") })

	err := at8(pool, mailer, now).sendDueSafely(t.Context(), now)

	assert.ErrorContains(t, err, "bad row")
	assert.ErrorIs(t, err, errTryAgain)
}

func TestSendDueStopsWhenTheServerTakesNoMail(t *testing.T) {
	pool := testdb.MigratedPool(t, database.MigrateUp)
	now := time.Date(2026, 12, 15, 13, 0, 0, 0, time.UTC)
	addPerson(t, pool, "Mackenson", "1990-12-15", false)
	addUser(t, pool, "a@example.com", "member", nil, `true, NULL`)
	addUser(t, pool, "b@example.com", "member", nil, `true, NULL`)
	mailer := mocks.NewMailer(t)
	mailer.EXPECT().Send(mock.Anything, mock.Anything).Return(fmt.Errorf("%w: %w: dial", mail.ErrNotSent, mail.ErrServerUnusable)).Once()

	require.ErrorIs(t, at8(pool, mailer, now).SendDue(t.Context(), now), errTryAgain)

	assert.Zero(t, countRows(t, pool, `SELECT count(*) FROM reminder_sends`))
}

func TestSendDueStopsBetweenSendsOnShutdown(t *testing.T) {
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

	require.ErrorIs(t, at8(pool, mailer, now).SendDue(ctx, now), context.Canceled)

	assert.Equal(t, 1, countRows(t, pool, `SELECT count(*) FROM reminder_sends`))
}

func TestSendDueSkipsLoginsPastNoonPartway(t *testing.T) {
	pool := testdb.MigratedPool(t, database.MigrateUp)
	addPerson(t, pool, "Mackenson", "1990-12-15", false)
	addUser(t, pool, "a@example.com", "member", nil, `true, NULL`)
	r := at8(pool, mocks.NewMailer(t), time.Date(2026, 12, 15, 17, 0, 0, 0, time.UTC))

	require.NoError(t, r.SendDue(t.Context(), time.Date(2026, 12, 15, 16, 59, 0, 0, time.UTC)))

	assert.Zero(t, countRows(t, pool, `SELECT count(*) FROM reminder_sends`))
}

func TestSendDueMailsEachLoginAt8InTheirOwnZone(t *testing.T) {
	tests := []struct {
		name string
		zone string
		// UTC instants the job checks at, in turn.
		checks []time.Time
		// The UTC instant each email went out, if any.
		want []time.Time
		// The birthday it tells of, being that login's own today.
		subject string
	}{
		{
			name:   "Los Angeles: at 8 there, not at 8 in New York",
			zone:   "America/Los_Angeles",
			checks: []time.Time{utc(2026, 12, 15, 13, 0), utc(2026, 12, 15, 15, 45), utc(2026, 12, 15, 16, 0)},
			want:   []time.Time{utc(2026, 12, 15, 16, 0)},
			// Mackenson's birthday is 15 December.
			subject: "Mackenson’s birthday is today",
		},
		{
			name:    "Tokyo: its own date, a day ahead of New York's",
			zone:    "Asia/Tokyo",
			checks:  []time.Time{utc(2026, 12, 15, 23, 0)},
			want:    []time.Time{utc(2026, 12, 15, 23, 0)},
			subject: "Rose’s birthday is today",
		},
		{
			name:    "Kolkata: 8 am falls on the half hour",
			zone:    "Asia/Kolkata",
			checks:  []time.Time{utc(2026, 12, 15, 2, 15), utc(2026, 12, 15, 2, 30)},
			want:    []time.Time{utc(2026, 12, 15, 2, 30)},
			subject: "Mackenson’s birthday is today",
		},
		{
			name:    "never reported one: the family's zone",
			zone:    "",
			checks:  []time.Time{utc(2026, 12, 15, 12, 45), utc(2026, 12, 15, 13, 0)},
			want:    []time.Time{utc(2026, 12, 15, 13, 0)},
			subject: "Mackenson’s birthday is today",
		},
		{
			name:    "a zone this server doesn't know: the family's zone",
			zone:    "Mars/Olympus_Mons",
			checks:  []time.Time{utc(2026, 12, 15, 13, 0)},
			want:    []time.Time{utc(2026, 12, 15, 13, 0)},
			subject: "Mackenson’s birthday is today",
		},
		{
			name: "summer time: 8 am moves with the clocks",
			zone: "America/New_York",
			// 8 am in New York is 12:00 UTC in summer (EDT), 13:00 in winter.
			checks:  []time.Time{utc(2026, 7, 4, 11, 45), utc(2026, 7, 4, 12, 0)},
			want:    []time.Time{utc(2026, 7, 4, 12, 0)},
			subject: "Lucien’s birthday is today",
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			pool := testdb.MigratedPool(t, database.MigrateUp)
			addPerson(t, pool, "Mackenson", "1990-12-15", false)
			addPerson(t, pool, "Rose", "1985-12-16", false)
			addPerson(t, pool, "Lucien", "1950-07-04", false)
			addUser(t, pool, "a@example.com", "member", nil, `true, NULL`)
			if tt.zone != "" {
				exec(t, pool, `UPDATE users SET time_zone = $1`, tt.zone)
			}
			mailer := mocks.NewMailer(t)
			var sentAt []time.Time
			var subjects []string
			var clock time.Time
			mailer.EXPECT().Send(mock.Anything, mock.Anything).RunAndReturn(func(_ context.Context, m mail.Message) error {
				sentAt = append(sentAt, clock)
				subjects = append(subjects, m.Subject)
				return nil
			}).Maybe()

			for _, clock = range tt.checks {
				require.NoError(t, at8(pool, mailer, clock).SendDue(t.Context(), clock))
			}
			// Later checks that morning send nothing more.
			last := tt.checks[len(tt.checks)-1]
			require.NoError(t, at8(pool, mailer, last.Add(checkEvery)).SendDue(t.Context(), last.Add(checkEvery)))

			assert.Equal(t, tt.want, sentAt)
			assert.Equal(t, []string{tt.subject}, subjects)
		})
	}
}

func TestSendDueStopsWhenTheClockReachesNoonMidRun(t *testing.T) {
	pool := testdb.MigratedPool(t, database.MigrateUp)
	addPerson(t, pool, "Mackenson", "1990-12-15", false)
	addUser(t, pool, "a@example.com", "member", nil, `true, NULL`)
	addUser(t, pool, "b@example.com", "member", nil, `true, NULL`)
	start := utc(2026, 12, 15, 16, 59) // 11:59 in New York
	clock := start
	mailer := mocks.NewMailer(t)
	mailer.EXPECT().Send(mock.Anything, mock.Anything).RunAndReturn(func(context.Context, mail.Message) error {
		clock = clock.Add(time.Minute)
		return nil
	}).Once()
	r := New(pool, mailer, base, eastern)
	r.now = func() time.Time { return clock }

	require.NoError(t, r.SendDue(t.Context(), start))

	assert.Equal(t, 1, countRows(t, pool, `SELECT count(*) FROM reminder_sends`))
}

func TestSendDueLeavesALoginThatMovedZoneSinceTheListWasRead(t *testing.T) {
	pool := testdb.MigratedPool(t, database.MigrateUp)
	addPerson(t, pool, "Mackenson", "1990-12-15", false)
	addUser(t, pool, "a@example.com", "member", nil, `true, NULL`)
	addUser(t, pool, "b@example.com", "member", nil, `true, NULL`)
	now := utc(2026, 12, 15, 13, 0)
	mailer := mocks.NewMailer(t)
	var sent []string
	mailer.EXPECT().Send(mock.Anything, mock.Anything).RunAndReturn(func(_ context.Context, m mail.Message) error {
		sent = append(sent, m.To)
		// The other one's device reports Los Angeles, where it's 5 am.
		exec(t, pool, `UPDATE users SET time_zone = 'America/Los_Angeles' WHERE email <> $1`, m.To)
		return nil
	})

	require.NoError(t, at8(pool, mailer, now).SendDue(t.Context(), now))

	assert.Len(t, sent, 1)
}

func TestSendDueReadsAFailingDayOnce(t *testing.T) {
	pool := testdb.MigratedPool(t, database.MigrateUp)
	addUser(t, pool, "a@example.com", "member", nil, `true, NULL`)
	addUser(t, pool, "b@example.com", "member", nil, `true, NULL`)
	now := utc(2026, 12, 15, 13, 0)
	r := at8(pool, mocks.NewMailer(t), now)
	exec(t, pool, `ALTER TABLE events RENAME TO events_away`)

	err := r.SendDue(t.Context(), now)

	require.ErrorIs(t, err, errTryAgain)
	assert.Equal(t, 1, strings.Count(err.Error(), "events on"))
}

func TestSendDueMailsOnceADayWhenTheZoneChangesMidMorning(t *testing.T) {
	pool := testdb.MigratedPool(t, database.MigrateUp)
	addPerson(t, pool, "Mackenson", "1990-12-15", false)
	addUser(t, pool, "a@example.com", "member", nil, `true, NULL`)
	mailer := mocks.NewMailer(t)
	mailer.EXPECT().Send(mock.Anything, mock.Anything).Return(nil).Once()
	ny := utc(2026, 12, 15, 13, 0)

	require.NoError(t, at8(pool, mailer, ny).SendDue(t.Context(), ny))
	// They fly west, and their device reports it before 8 am there.
	exec(t, pool, `UPDATE users SET time_zone = 'America/Los_Angeles'`)
	la := utc(2026, 12, 15, 16, 0)
	require.NoError(t, at8(pool, mailer, la).SendDue(t.Context(), la))

	assert.Equal(t, 1, countRows(t, pool, `SELECT count(*) FROM reminder_sends`))
}

func TestUntilNextCheck(t *testing.T) {
	tests := []struct {
		name string
		now  time.Time
		want time.Duration
	}{
		{name: "on a quarter hour, the next one", now: utc(2026, 12, 15, 13, 0), want: 15 * time.Minute},
		{name: "partway, the rest of it", now: utc(2026, 12, 15, 13, 7).Add(30 * time.Second), want: 7*time.Minute + 30*time.Second},
		{name: "in a half-hour zone, the same quarter hours", now: time.Date(2026, 12, 15, 7, 50, 0, 0, mustLoad("Asia/Kolkata")), want: 10 * time.Minute},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			assert.Equal(t, tt.want, untilNextCheck(tt.now))
		})
	}
}

func TestInSendWindow(t *testing.T) {
	tests := []struct {
		name string
		now  time.Time
		want bool
	}{
		{name: "before 8", now: at(2026, 12, 15, 7, 59), want: false},
		{name: "at 8", now: at(2026, 12, 15, 8, 0), want: true},
		{name: "a late morning", now: at(2026, 12, 15, 11, 59), want: true},
		{name: "from noon", now: at(2026, 12, 15, 12, 0), want: false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			assert.Equal(t, tt.want, inSendWindow(tt.now))
		})
	}
}

func utc(y int, m time.Month, d, h, min int) time.Time {
	return time.Date(y, m, d, h, min, 0, 0, time.UTC)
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
