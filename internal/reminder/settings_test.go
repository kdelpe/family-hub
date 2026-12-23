package reminder

import (
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/kdelpe/family-hub/internal/database"
	"github.com/kdelpe/family-hub/internal/database/gen"
	"github.com/kdelpe/family-hub/internal/testdb"
)

func TestSettingsGetAndSet(t *testing.T) {
	tests := []struct {
		name     string
		disabled bool
		set      *bool
		want     Setting
		wantErr  error
	}{
		{name: "on by default", want: Setting{Email: "a@example.com", On: true}},
		{name: "turned off", set: new(false), want: Setting{Email: "a@example.com", On: false}},
		{name: "turned back on", set: new(true), want: Setting{Email: "a@example.com", On: true}},
		{name: "a disabled login can't read it", disabled: true, wantErr: ErrNoUser},
		{name: "or change it", disabled: true, set: new(true), wantErr: ErrNoUser},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			pool := testdb.MigratedPool(t, database.MigrateUp)
			id, _ := addLogin(t, pool, tt.disabled)
			s := NewSettings(pool)

			var got Setting
			var err error
			if tt.set != nil {
				got, err = s.Set(t.Context(), id, *tt.set)
			} else {
				got, err = s.Get(t.Context(), id)
			}

			require.ErrorIs(t, err, tt.wantErr)
			assert.Equal(t, tt.want, got)
		})
	}
}

func TestSettingsStop(t *testing.T) {
	tests := []struct {
		name        string
		disabled    bool
		emailChange bool
		otherToken  bool
		twice       bool
		wantErr     error
		wantOn      bool
	}{
		{name: "turns it off"},
		{name: "a second click is fine", twice: true},
		{name: "an unknown link", otherToken: true, wantErr: ErrUnknownToken, wantOn: true},
		{name: "a disabled login's link", disabled: true, wantErr: ErrUnknownToken, wantOn: true},
		{name: "a link from before the address changed", emailChange: true, wantErr: ErrUnknownToken, wantOn: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			pool := testdb.MigratedPool(t, database.MigrateUp)
			ctx := t.Context()
			id, token := addLogin(t, pool, tt.disabled)
			if tt.emailChange {
				require.NoError(t, gen.New(pool).ChangeEmail(ctx, gen.ChangeEmailParams{ID: id, Email: "new@example.com"}))
			}
			if tt.otherToken {
				token = uuid.New()
			}
			s := NewSettings(pool)
			if tt.twice {
				require.NoError(t, s.Stop(ctx, token))
			}

			err := s.Stop(ctx, token)

			require.ErrorIs(t, err, tt.wantErr)
			var on bool
			require.NoError(t, pool.QueryRow(ctx, `SELECT reminder_emails FROM users WHERE id = $1`, id).Scan(&on))
			assert.Equal(t, tt.wantOn, on)
		})
	}
}

func addLogin(t *testing.T, pool *pgxpool.Pool, disabled bool) (id, stopToken uuid.UUID) {
	t.Helper()
	disabledAt := "NULL"
	if disabled {
		disabledAt = "now()"
	}
	addUser(t, pool, "a@example.com", "member", nil, `true, `+disabledAt)
	require.NoError(t, pool.QueryRow(t.Context(), `SELECT id, email_stop_token FROM users WHERE email = 'a@example.com'`).Scan(&id, &stopToken))
	return id, stopToken
}

func TestSettingsSetTimeZone(t *testing.T) {
	tests := []struct {
		name    string
		zone    string
		want    *string
		wantErr error
	}{
		{name: "an IANA zone", zone: "America/Los_Angeles", want: new("America/Los_Angeles")},
		{name: "UTC", zone: "UTC", want: new("UTC")},
		{name: "blank", zone: "", wantErr: ErrBadTimeZone},
		{name: "the server's own", zone: "Local", wantErr: ErrBadTimeZone},
		{name: "the server's own, any case", zone: "local", wantErr: ErrBadTimeZone},
		{name: "not a zone", zone: "Mars/Olympus_Mons", wantErr: ErrBadTimeZone},
		{name: "a path", zone: "../../etc/passwd", wantErr: ErrBadTimeZone},
		{name: "too long", zone: strings.Repeat("A", 65), wantErr: ErrBadTimeZone},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			pool := testdb.MigratedPool(t, database.MigrateUp)
			id, _ := addLogin(t, pool, false)

			err := NewSettings(pool).SetTimeZone(t.Context(), id, tt.zone)

			require.ErrorIs(t, err, tt.wantErr)
			var got *string
			require.NoError(t, pool.QueryRow(t.Context(), `SELECT time_zone FROM users WHERE id = $1`, id).Scan(&got))
			assert.Equal(t, tt.want, got)
		})
	}
}

func TestSettingsSetTimeZoneForADisabledLogin(t *testing.T) {
	pool := testdb.MigratedPool(t, database.MigrateUp)
	id, _ := addLogin(t, pool, true)

	require.ErrorIs(t, NewSettings(pool).SetTimeZone(t.Context(), id, "UTC"), ErrNoUser)
}

func TestSettingsSetTimeZoneAgainIsFine(t *testing.T) {
	pool := testdb.MigratedPool(t, database.MigrateUp)
	id, _ := addLogin(t, pool, false)
	s := NewSettings(pool)

	require.NoError(t, s.SetTimeZone(t.Context(), id, "UTC"))
	require.NoError(t, s.SetTimeZone(t.Context(), id, "UTC"))
}
