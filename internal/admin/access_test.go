package admin

import (
	"context"
	"fmt"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"

	"github.com/kdelpe/family-hub/internal/auth"
	"github.com/kdelpe/family-hub/internal/database"
	"github.com/kdelpe/family-hub/internal/database/gen"
	"github.com/kdelpe/family-hub/internal/mail"
	mailmocks "github.com/kdelpe/family-hub/internal/mail/mocks"
	"github.com/kdelpe/family-hub/internal/testdb"
)

func TestNormalizeRequest(t *testing.T) {
	ask := func(edit func(*AccessRequestInput)) AccessRequestInput {
		in := AccessRequestInput{FirstName: "Darline", LastName: "Monestime", BirthDate: new("1990-03-14"), Email: "darline@example.com"}
		if edit != nil {
			edit(&in)
		}
		return in
	}
	tomorrow, later := time.Now().AddDate(0, 0, 1).Format(time.DateOnly), time.Now().AddDate(0, 0, 3).Format(time.DateOnly)
	tests := []struct {
		name         string
		in           AccessRequestInput
		needBirthday bool
		want         AccessRequestInput
		wantFull     string
		wantErr      string
	}{
		{name: "trimmed; blank names, middle name, maiden name, nickname and note dropped",
			in: AccessRequestInput{FirstName: " Darline ", MiddleName: new("  "), MaidenName: new(" "), LastName: " Monestime ", Nickname: new(" "), BirthDate: new(" 1990-03-14 "),
				Email: " Darline@Example.com ", Side: new("second"), Relationship: new("daughter"), RelatedNames: []string{" Frantz Monestime ", "  "}, Note: new("  ")},
			needBirthday: true,
			want: AccessRequestInput{FirstName: "Darline", LastName: "Monestime", BirthDate: new("1990-03-14"), Email: "darline@example.com",
				Side: new("second"), Relationship: new("daughter"), RelatedNames: []string{"Frantz Monestime"}},
			wantFull: "Darline Monestime"},
		{name: "every name", in: ask(func(in *AccessRequestInput) { in.MiddleName, in.Nickname = new("Rose"), new("Dede") }),
			want: AccessRequestInput{FirstName: "Darline", MiddleName: new("Rose"), LastName: "Monestime", Nickname: new("Dede"), BirthDate: new("1990-03-14"),
				Email: "darline@example.com", RelatedNames: []string{}},
			wantFull: "Darline Rose Monestime"},
		{name: "a maiden name, said between the first and last names",
			in: ask(func(in *AccessRequestInput) { in.MaidenName, in.LastName = new(" Monestime "), "Pluviose" }),
			want: AccessRequestInput{FirstName: "Darline", MaidenName: new("Monestime"), LastName: "Pluviose", BirthDate: new("1990-03-14"),
				Email: "darline@example.com", RelatedNames: []string{}},
			wantFull: "Darline Monestime Pluviose"},
		{name: "a maiden name also given as the middle name, said once",
			in: ask(func(in *AccessRequestInput) {
				in.MiddleName, in.MaidenName, in.LastName = new("Monestime"), new("Monestime"), "Pluviose"
			}),
			want: AccessRequestInput{FirstName: "Darline", MiddleName: new("Monestime"), MaidenName: new("Monestime"), LastName: "Pluviose",
				BirthDate: new("1990-03-14"), Email: "darline@example.com", RelatedNames: []string{}},
			wantFull: "Darline Monestime Pluviose"},
		{name: "a maiden name that differs from the last name only by an accent and a hyphen, said once",
			in: ask(func(in *AccessRequestInput) { in.MaidenName, in.LastName = new("Jean Louis"), "Jéan-Louis" }),
			want: AccessRequestInput{FirstName: "Darline", MaidenName: new("Jean Louis"), LastName: "Jéan-Louis", BirthDate: new("1990-03-14"),
				Email: "darline@example.com", RelatedNames: []string{}},
			wantFull: "Darline Jéan-Louis"},
		{name: "names typed all in lowercase get capitals; one with a capital stays as typed",
			in: ask(func(in *AccessRequestInput) {
				in.FirstName, in.MiddleName, in.MaidenName, in.LastName, in.Nickname = "darline", new("marie-rose"), new("o'neil"), "de la Cruz", new("ti k")
			}),
			want: AccessRequestInput{FirstName: "Darline", MiddleName: new("Marie-Rose"), MaidenName: new("O'Neil"), LastName: "de la Cruz",
				Nickname: new("Ti K"), BirthDate: new("1990-03-14"), Email: "darline@example.com", RelatedNames: []string{}},
			wantFull: "Darline Marie-Rose O'Neil de la Cruz"},
		{name: "a lowercase maiden name the same as the last name, capitalized and said once",
			in: ask(func(in *AccessRequestInput) { in.MaidenName = new("monestime") }),
			want: AccessRequestInput{FirstName: "Darline", MaidenName: new("Monestime"), LastName: "Monestime", BirthDate: new("1990-03-14"),
				Email: "darline@example.com", RelatedNames: []string{}},
			wantFull: "Darline Monestime"},
		{name: "related names typed in lowercase get capitals",
			in: ask(func(in *AccessRequestInput) { in.RelatedNames = []string{"marie pluviose", "Frantz de la Cruz"} }),
			want: AccessRequestInput{FirstName: "Darline", LastName: "Monestime", BirthDate: new("1990-03-14"), Email: "darline@example.com",
				RelatedNames: []string{"Marie Pluviose", "Frantz de la Cruz"}},
			wantFull: "Darline Monestime"},
		{name: "a Greek maiden name in capitals, matching the last name's final sigma, said once",
			in: ask(func(in *AccessRequestInput) { in.MaidenName, in.LastName = new("ΖΩΤΟΣ"), "Ζωτος" }),
			want: AccessRequestInput{FirstName: "Darline", MaidenName: new("ΖΩΤΟΣ"), LastName: "Ζωτος", BirthDate: new("1990-03-14"),
				Email: "darline@example.com", RelatedNames: []string{}},
			wantFull: "Darline Ζωτος"},
		{name: "a maiden name the same as the last name, said once",
			in: ask(func(in *AccessRequestInput) { in.MaidenName = new("MONESTIME") }),
			want: AccessRequestInput{FirstName: "Darline", MaidenName: new("MONESTIME"), LastName: "Monestime", BirthDate: new("1990-03-14"),
				Email: "darline@example.com", RelatedNames: []string{}},
			wantFull: "Darline Monestime"},
		{name: "a suggestion without a birthday", in: ask(func(in *AccessRequestInput) { in.BirthDate = nil }),
			want: AccessRequestInput{FirstName: "Darline", LastName: "Monestime", Email: "darline@example.com", RelatedNames: []string{}}, wantFull: "Darline Monestime"},
		{name: "a birthday tomorrow somewhere else", in: ask(func(in *AccessRequestInput) { in.BirthDate = &tomorrow }), needBirthday: true,
			want:     AccessRequestInput{FirstName: "Darline", LastName: "Monestime", BirthDate: &tomorrow, Email: "darline@example.com", RelatedNames: []string{}},
			wantFull: "Darline Monestime"},
		{name: "a note over lines, with a tab and Windows line ends", in: ask(func(in *AccessRequestInput) { in.Note = new("Hi\tthere\r\nyou") }),
			want: AccessRequestInput{FirstName: "Darline", LastName: "Monestime", BirthDate: new("1990-03-14"), Email: "darline@example.com",
				RelatedNames: []string{}, Note: new("Hi\tthere\nyou")},
			wantFull: "Darline Monestime"},

		{name: "a bad email", in: ask(func(in *AccessRequestInput) { in.Email = "darline" }), wantErr: "the email must be"},
		{name: "no first name", in: ask(func(in *AccessRequestInput) { in.FirstName = " " }), wantErr: "the first name must be"},
		{name: "no last name", in: ask(func(in *AccessRequestInput) { in.LastName = "" }), wantErr: "the last name must be"},
		{name: "a first name over two lines", in: ask(func(in *AccessRequestInput) { in.FirstName = "Dar\nline" }), wantErr: "the first name must be"},
		{name: "a last name too long", in: ask(func(in *AccessRequestInput) { in.LastName = strings.Repeat("a", maxPersonName+1) }),
			wantErr: "the last name must be"},
		{name: "a middle name with a tab", in: ask(func(in *AccessRequestInput) { in.MiddleName = new("a\tb") }), wantErr: "the middle name must be"},
		{name: "a maiden name over two lines", in: ask(func(in *AccessRequestInput) { in.MaidenName = new("Mone\nstime") }),
			wantErr: "the maiden name must be"},
		{name: "a nickname too long", in: ask(func(in *AccessRequestInput) { in.Nickname = new(strings.Repeat("a", maxPersonName+1)) }),
			wantErr: "the nickname must be"},
		{name: "no birthday", in: ask(func(in *AccessRequestInput) { in.BirthDate = nil }), needBirthday: true, wantErr: "a birthday is required"},
		{name: "a blank birthday", in: ask(func(in *AccessRequestInput) { in.BirthDate = new(" ") }), needBirthday: true, wantErr: "a birthday is required"},
		{name: "a birthday that isn't a date", in: ask(func(in *AccessRequestInput) { in.BirthDate = new("1990-02-30") }), wantErr: "a date like"},
		{name: "a birthday in a few days", in: ask(func(in *AccessRequestInput) { in.BirthDate = &later }), wantErr: "can't be in the future"},
		{name: "a birthday before 1900", in: ask(func(in *AccessRequestInput) { in.BirthDate = new("1899-12-31") }), wantErr: "1900 or later"},
		{name: "a side that isn't one", in: ask(func(in *AccessRequestInput) { in.Side = new("both") }), wantErr: "side must be"},
		{name: "a relationship off the list", in: ask(func(in *AccessRequestInput) { in.Relationship = new("friend") }), wantErr: "relationship must be"},
		{name: "five names", in: ask(func(in *AccessRequestInput) { in.RelatedNames = []string{"a", "b", "c", "d", "e"} }), wantErr: "at most 4 names"},
		{name: "a related name with a tab", in: ask(func(in *AccessRequestInput) { in.RelatedNames = []string{"a\tb"} }), wantErr: "each name must be"},
		{name: "a NUL in the note", in: ask(func(in *AccessRequestInput) { in.Note = new("a\x00b") }), wantErr: "the note contains a character"},
		{name: "a note too long", in: ask(func(in *AccessRequestInput) { in.Note = new(strings.Repeat("a", maxRequestNote+1)) }), wantErr: "the note must be"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := normalizeRequest(tt.in, tt.needBirthday)

			if tt.wantErr != "" {
				require.ErrorIs(t, err, ErrInvalidAccessRequest)
				assert.Contains(t, err.Error(), tt.wantErr)
				return
			}
			require.NoError(t, err)
			assert.Equal(t, tt.want, got.AccessRequestInput)
			assert.Equal(t, tt.wantFull, got.params("self", nil).FullName)
		})
	}
}

func TestTheQueueShowsEachNameAndTheBirthday(t *testing.T) {
	pool := testdb.MigratedPool(t, database.MigrateUp)
	svc := NewAccessRequests(pool)
	require.NoError(t, svc.Submit(t.Context(), AccessRequestInput{FirstName: "Nadège", MiddleName: new("Rose"), MaidenName: new("Monestime"),
		LastName: "Pluviose", Nickname: new("Dede"), BirthDate: new("1990-03-14"), Email: "nadege@example.com"}))
	_, err := pool.Exec(t.Context(), `INSERT INTO access_requests (full_name, email, source) VALUES ('Older Request', 'older@example.com', 'self')`)
	require.NoError(t, err)

	requests, err := svc.List(t.Context())

	require.NoError(t, err)
	require.Len(t, requests, 2)
	got := requests[0]
	assert.Equal(t, "Nadège Rose Monestime Pluviose", got.FullName)
	assert.Equal(t, []*string{new("Nadège"), new("Rose"), new("Monestime"), new("Pluviose"), new("Dede"), new("1990-03-14")},
		[]*string{got.FirstName, got.MiddleName, got.MaidenName, got.LastName, got.Nickname, got.BirthDate})
	older := requests[1]
	assert.Equal(t, "Older Request", older.FullName, "a request from before keeps its one name")
	assert.Nil(t, older.FirstName)
	assert.Nil(t, older.BirthDate)
}

func TestSubmitStoresOnePendingRequestPerEmail(t *testing.T) {
	pool := testdb.MigratedPool(t, database.MigrateUp)
	svc := NewAccessRequests(pool)
	first := AccessRequestInput{FirstName: "Darline", LastName: "Monestime", BirthDate: new("1990-03-14"), Email: "darline@example.com", RelatedNames: []string{"Frantz Monestime"}}

	require.NoError(t, svc.Submit(t.Context(), first))
	require.NoError(t, svc.Submit(t.Context(), AccessRequestInput{FirstName: "Someone", LastName: "Else", BirthDate: new("1990-03-14"), Email: "DARLINE@example.com"}))

	requests, err := svc.List(t.Context())
	require.NoError(t, err)
	require.Len(t, requests, 1)
	assert.Equal(t, "Darline Monestime", requests[0].FullName, "the pending one is left as it was")
	assert.Equal(t, "self", requests[0].Source)
}

func TestRepeatsDontSpendTheAddressBudget(t *testing.T) {
	pool := testdb.MigratedPool(t, database.MigrateUp)
	svc := NewAccessRequests(pool)
	admin := insertUser(t, pool, "admin@example.com")
	for range accessRequestsPerEmail + 3 {
		require.NoError(t, svc.Submit(t.Context(), AccessRequestInput{FirstName: "Junk", LastName: "Pluviose", BirthDate: new("1990-03-14"), Email: "darline@example.com"}))
	}
	_, err := pool.Exec(t.Context(), `UPDATE access_requests SET status = 'declined', reviewed_by = $1, reviewed_at = now()`, admin)
	require.NoError(t, err)

	require.NoError(t, svc.Submit(t.Context(), AccessRequestInput{FirstName: "Darline", LastName: "Monestime", BirthDate: new("1990-03-14"), Email: "darline@example.com"}))

	assert.Equal(t, 1, countRows(t, pool, `SELECT count(*) FROM access_requests WHERE status = 'pending' AND full_name = 'Darline Monestime'`))
}

func TestRepeatsThatLoseARaceGiveTheirTokenBack(t *testing.T) {
	// Its own pool: the default is as small as 4 connections on a 4-CPU runner, and every repeat must wait at once.
	cfg := testdb.MigratedPool(t, database.MigrateUp).Config()
	cfg.MaxConns = accessRequestsPerEmail + 3
	pool, err := pgxpool.NewWithConfig(t.Context(), cfg)
	require.NoError(t, err)
	t.Cleanup(pool.Close)
	svc := NewAccessRequests(pool)
	admin := insertUser(t, pool, "admin@example.com")
	// A request for the address still being stored: every Submit passes the pending check, then waits on it.
	first, err := pool.Begin(t.Context())
	require.NoError(t, err)
	t.Cleanup(func() { _ = first.Rollback(context.Background()) })
	_, err = first.Exec(t.Context(), `INSERT INTO access_requests (full_name, email, source) VALUES ('First', 'darline@example.com', 'self')`)
	require.NoError(t, err)
	var firstPID int
	require.NoError(t, first.QueryRow(t.Context(), `SELECT pg_backend_pid()`).Scan(&firstPID))

	const repeats = accessRequestsPerEmail
	var wg sync.WaitGroup
	for range repeats {
		wg.Go(func() {
			assert.NoError(t, svc.Submit(t.Context(), AccessRequestInput{FirstName: "Repeat", LastName: "Pluviose", BirthDate: new("1990-03-14"), Email: "darline@example.com"}))
		})
	}
	// Only waits on this test's transaction: other packages' tests share the database.
	require.Eventually(t, func() bool {
		var waiting int
		require.NoError(t, pool.QueryRow(t.Context(), `SELECT count(*) FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))`, firstPID).Scan(&waiting))
		return waiting == repeats
	}, 10*time.Second, 10*time.Millisecond, "every repeat waits on the first")
	require.NoError(t, first.Commit(t.Context()))
	wg.Wait()

	for range accessRequestsPerEmail {
		_, err := pool.Exec(t.Context(), `UPDATE access_requests SET status = 'declined', reviewed_by = $1, reviewed_at = now() WHERE status = 'pending'`, admin)
		require.NoError(t, err)
		require.NoError(t, svc.Submit(t.Context(), AccessRequestInput{FirstName: "Darline", LastName: "Monestime", BirthDate: new("1990-03-14"), Email: "darline@example.com"}))
	}

	assert.Equal(t, accessRequestsPerEmail, countRows(t, pool, `SELECT count(*) FROM access_requests WHERE full_name = 'Darline Monestime'`),
		"the repeats stored nothing, so the whole budget is left")
}

func TestSubmitStopsAfterFiveAnHourPerEmail(t *testing.T) {
	pool := testdb.MigratedPool(t, database.MigrateUp)
	svc := NewAccessRequests(pool)
	admin := insertUser(t, pool, "admin@example.com")

	for range accessRequestsPerEmail + 1 {
		require.NoError(t, svc.Submit(t.Context(), AccessRequestInput{FirstName: "Darline", LastName: "Pluviose", BirthDate: new("1990-03-14"), Email: "darline@example.com"}))
		// Declined each time, so the next one isn't just dropped as a repeat.
		_, err := pool.Exec(t.Context(), `UPDATE access_requests SET status = 'declined', reviewed_by = $1, reviewed_at = now() WHERE status = 'pending'`, admin)
		require.NoError(t, err)
	}

	assert.Equal(t, accessRequestsPerEmail, countRows(t, pool, `SELECT count(*) FROM access_requests`))
}

func TestListMatchesNamesAndShowsTheQueue(t *testing.T) {
	pool := testdb.MigratedPool(t, database.MigrateUp)
	svc := NewAccessRequests(pool)
	admin := insertUser(t, pool, "admin@example.com")
	frantz := insertNamedPerson(t, pool, "Frantz", "Monestime")
	stanley := insertNamedPerson(t, pool, "Stanley", "Jean-Louis")
	gone := insertNamedPerson(t, pool, "Gone", "Away")
	jo := insertNamedPerson(t, pool, "Joseph", "Pierre")
	_, err := pool.Exec(t.Context(), `UPDATE persons SET nickname = 'Ti Jo' WHERE id = $1`, jo)
	require.NoError(t, err)
	_, err = pool.Exec(t.Context(), `UPDATE persons SET deleted_at = now() WHERE id = $1`, gone)
	require.NoError(t, err)
	var suggester uuid.UUID
	require.NoError(t, pool.QueryRow(t.Context(), `INSERT INTO users (email, role, person_id) VALUES ('stanley@example.com', 'member', $1) RETURNING id`, stanley).Scan(&suggester))
	insert := func(email, status, age string, names []string, suggestedBy *uuid.UUID) {
		t.Helper()
		if names == nil {
			names = []string{}
		}
		source := "self"
		if suggestedBy != nil {
			source = "member_suggestion"
		}
		_, err := pool.Exec(t.Context(), `INSERT INTO access_requests (full_name, email, related_names, source, suggested_by, status, reviewed_by, reviewed_at, created_at)
			VALUES ($1, $1, $2, $3, $4, $5, CASE WHEN $5 <> 'pending' THEN $6::uuid END, CASE WHEN $5 <> 'pending' THEN now() - $7::interval END, now() - $7::interval)`,
			email, names, source, suggestedBy, status, admin, age)
		require.NoError(t, err)
	}
	insert("declined@example.com", "declined", "1 day", nil, nil)
	insert("declined-today@example.com", "declined", "1 minute", []string{"Frantz Monestim"}, nil)
	insert("old@example.com", "declined", "91 days", nil, nil)
	insert("approved@example.com", "approved", "1 day", nil, nil)
	insert("second@example.com", "pending", "1 hour", nil, &suggester)
	insert("first@example.com", "pending", "2 hours", []string{"Frantz Monestim", "Gone Away", "Nobody Here", "Ti Jo"}, nil)

	requests, err := svc.List(t.Context())

	require.NoError(t, err)
	var emails []string
	for _, r := range requests {
		emails = append(emails, r.Email)
	}
	assert.Equal(t, []string{"first@example.com", "second@example.com", "declined-today@example.com", "declined@example.com"}, emails,
		"pending oldest first, then the latest declines")
	assert.Equal(t, []RelatedName{{Name: "Frantz Monestim", Match: &PersonName{PersonID: frantz, Name: "Frantz Monestime"}}}, requests[2].RelatedNames,
		"a name in two requests matches in both")
	assert.Equal(t, []RelatedName{
		{Name: "Frantz Monestim", Match: &PersonName{PersonID: frantz, Name: "Frantz Monestime"}},
		{Name: "Gone Away"},
		{Name: "Nobody Here"},
		{Name: "Ti Jo", Match: &PersonName{PersonID: jo, Name: "Joseph Pierre", Nickname: new("Ti Jo")}},
	}, requests[0].RelatedNames, "a near spelling or a nickname matches; deleted people and strangers don't")
	assert.Equal(t, &PersonName{PersonID: stanley, Name: "Stanley Jean-Louis"}, requests[1].SuggestedBy)
}

func TestDeclineAndReopen(t *testing.T) {
	pool := testdb.MigratedPool(t, database.MigrateUp)
	svc := NewAccessRequests(pool)
	admin := insertUser(t, pool, "admin@example.com")
	require.NoError(t, svc.Submit(t.Context(), AccessRequestInput{FirstName: "Darline", LastName: "Pluviose", BirthDate: new("1990-03-14"), Email: "darline@example.com"}))
	requests, err := svc.List(t.Context())
	require.NoError(t, err)
	id := requests[0].ID

	tests := []struct {
		name    string
		do      func() error
		wantErr error
	}{
		{name: "reopening a pending one", do: func() error { return svc.Reopen(t.Context(), id) }, wantErr: ErrAccessRequestState},
		{name: "declined", do: func() error { return svc.Decline(t.Context(), admin, id) }},
		{name: "declining twice", do: func() error { return svc.Decline(t.Context(), admin, id) }, wantErr: ErrAccessRequestState},
		{name: "an unknown one", do: func() error { return svc.Decline(t.Context(), admin, uuid.New()) }, wantErr: ErrAccessRequestNotFound},
		{name: "reopened", do: func() error { return svc.Reopen(t.Context(), id) }},
		{name: "declined again", do: func() error { return svc.Decline(t.Context(), admin, id) }},
		{name: "a new request meanwhile", do: func() error {
			return svc.Submit(t.Context(), AccessRequestInput{FirstName: "Darline", LastName: "again", BirthDate: new("1990-03-14"), Email: "darline@example.com"})
		}},
		{name: "reopening while another is pending", do: func() error { return svc.Reopen(t.Context(), id) }, wantErr: ErrAccessRequestState},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := tt.do()

			if tt.wantErr != nil {
				assert.ErrorIs(t, err, tt.wantErr)
				return
			}
			assert.NoError(t, err)
		})
	}
}

func TestAnInviteApprovesItsRequest(t *testing.T) {
	tests := []struct {
		name       string
		status     string
		unknown    bool
		wantErr    error
		wantStatus string
	}{
		{name: "a pending request is approved", status: "pending", wantStatus: "approved"},
		{name: "a declined one can't be", status: "declined", wantErr: ErrAccessRequestState, wantStatus: "declined"},
		{name: "an unknown one", status: "pending", unknown: true, wantErr: ErrInvalidAccessRequest, wantStatus: "pending"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			pool := testdb.MigratedPool(t, database.MigrateUp)
			admin := insertUser(t, pool, "admin@example.com")
			person := insertPerson(t, pool)
			var request uuid.UUID
			require.NoError(t, pool.QueryRow(t.Context(), `INSERT INTO access_requests (full_name, email, source, status, reviewed_by, reviewed_at)
				VALUES ('Darline', 'darline@example.com', 'self', $1, CASE WHEN $1 <> 'pending' THEN $2::uuid END, CASE WHEN $1 <> 'pending' THEN now() END)
				RETURNING id`, tt.status, admin).Scan(&request))
			if tt.unknown {
				request = uuid.New()
			}
			mailer := mailmocks.NewMailer(t)
			if tt.wantErr == nil {
				mailer.EXPECT().Send(mock.Anything, mock.Anything).Return(nil).Once()
			}

			user, err := NewUsers(pool, mailer, testBaseURL).Invite(t.Context(), InviteInput{
				Email: "darline@example.com", Role: auth.RoleMember, PersonID: person, SentBy: admin, AccessRequestID: &request,
			})

			if tt.wantErr != nil {
				require.ErrorIs(t, err, tt.wantErr)
				assert.Zero(t, countRows(t, pool, `SELECT count(*) FROM users WHERE email = 'darline@example.com'`), "nothing saved")
			} else {
				require.NoError(t, err)
				var invited *uuid.UUID
				require.NoError(t, pool.QueryRow(t.Context(), `SELECT invited_user_id FROM access_requests WHERE id = $1`, request).Scan(&invited))
				assert.Equal(t, &user.ID, invited)
			}
			var status string
			require.NoError(t, pool.QueryRow(t.Context(), `SELECT status FROM access_requests`).Scan(&status))
			assert.Equal(t, tt.wantStatus, status)
		})
	}
}

func TestCleanupDeletesDeclinesAfterNinetyDays(t *testing.T) {
	pool := testdb.MigratedPool(t, database.MigrateUp)
	admin := insertUser(t, pool, "admin@example.com")
	for _, r := range []struct{ email, status, age string }{
		{"old@example.com", "declined", "91 days"}, {"recent@example.com", "declined", "89 days"}, {"approved@example.com", "approved", "200 days"},
	} {
		_, err := pool.Exec(t.Context(), `INSERT INTO access_requests (full_name, email, source, status, reviewed_by, reviewed_at)
			VALUES ('x', $1, 'self', $2, $3, now() - $4::interval)`, r.email, r.status, admin, r.age)
		require.NoError(t, err)
	}

	n, err := gen.New(pool).DeleteOldDeclinedAccessRequests(t.Context(), 1000)

	require.NoError(t, err)
	assert.Equal(t, int64(1), n)
	assert.Zero(t, countRows(t, pool, `SELECT count(*) FROM access_requests WHERE email = 'old@example.com'`))
}

func insertNamedPerson(t *testing.T, pool *pgxpool.Pool, first, last string) uuid.UUID {
	t.Helper()
	var id uuid.UUID
	require.NoError(t, pool.QueryRow(t.Context(), `INSERT INTO persons (first_name, last_name) VALUES ($1, $2) RETURNING id`, first, last).Scan(&id))
	return id
}

func countRows(t *testing.T, pool *pgxpool.Pool, sql string) int {
	t.Helper()
	var n int
	require.NoError(t, pool.QueryRow(context.Background(), sql).Scan(&n))
	return n
}

func TestSuggest(t *testing.T) {
	pool := testdb.MigratedPool(t, database.MigrateUp)
	svc := NewAccessRequests(pool)
	stanley := insertNamedPerson(t, pool, "Stanley", "Jean-Louis")
	var member uuid.UUID
	require.NoError(t, pool.QueryRow(t.Context(), `INSERT INTO users (email, role, person_id) VALUES ('stanley@example.com', 'member', $1) RETURNING id`, stanley).Scan(&member))
	kervens := AccessRequestInput{FirstName: "Kervens", LastName: "Pluviose", BirthDate: new("1990-03-14"), Email: "kervens@example.com", Relationship: new("cousin")}

	var unlinked uuid.UUID
	require.NoError(t, pool.QueryRow(t.Context(), `INSERT INTO users (email, role) VALUES ('unlinked@example.com', 'member') RETURNING id`).Scan(&unlinked))
	require.ErrorIs(t, svc.Suggest(t.Context(), unlinked, stanley, kervens), ErrNotLinked, "a login linked to nobody can't suggest")
	require.NoError(t, svc.Submit(t.Context(), AccessRequestInput{FirstName: "Pending", LastName: "Pluviose", BirthDate: new("1990-03-14"), Email: "pending@example.com"}))
	require.ErrorIs(t, svc.Suggest(t.Context(), unlinked, stanley, AccessRequestInput{FirstName: "Pending", LastName: "Pluviose", BirthDate: new("1990-03-14"), Email: "pending@example.com"}), ErrNotLinked,
		"the same answer for an email with a pending request, so it can't tell which have one")
	_, err := pool.Exec(t.Context(), `DELETE FROM access_requests`)
	require.NoError(t, err)
	gone := insertNamedPerson(t, pool, "Gone", "Away")
	var goneLogin uuid.UUID
	require.NoError(t, pool.QueryRow(t.Context(), `INSERT INTO users (email, role, person_id) VALUES ('gone@example.com', 'member', $1) RETURNING id`, gone).Scan(&goneLogin))
	_, err = pool.Exec(t.Context(), `UPDATE persons SET deleted_at = now() WHERE id = $1`, gone)
	require.NoError(t, err)
	require.ErrorIs(t, svc.Suggest(t.Context(), goneLogin, gone, kervens), ErrNotLinked, "nor one linked to someone deleted")
	require.ErrorIs(t, svc.Suggest(t.Context(), member, stanley, AccessRequestInput{FirstName: "Kervens", LastName: "Pluviose", BirthDate: new("1990-03-14"), Email: "nope"}), ErrInvalidAccessRequest)
	require.ErrorIs(t, svc.Suggest(t.Context(), member, gone, kervens), ErrRelinked, "nor one made as someone the login was linked to before")
	require.NoError(t, svc.Suggest(t.Context(), member, stanley, kervens))
	require.NoError(t, svc.Submit(t.Context(), AccessRequestInput{FirstName: "Someone", LastName: "else", BirthDate: new("1990-03-14"), Email: "kervens@example.com"}), "a stranger's repeat is dropped")

	require.NoError(t, svc.Suggest(t.Context(), member, stanley, AccessRequestInput{FirstName: "Kervens", LastName: "again", BirthDate: new("1990-03-14"), Email: "kervens@example.com"}),
		"a member's repeat is dropped too")

	requests, err := svc.List(t.Context())
	require.NoError(t, err)
	require.Len(t, requests, 1)
	assert.Equal(t, "Kervens Pluviose", requests[0].FullName)
	assert.Equal(t, "member_suggestion", requests[0].Source)
	assert.Equal(t, &PersonName{PersonID: stanley, Name: "Stanley Jean-Louis"}, requests[0].SuggestedBy)
}

func TestASuggestionWaitsForAnUnlinkInProgress(t *testing.T) {
	pool := testdb.MigratedPool(t, database.MigrateUp)
	svc := NewAccessRequests(pool)
	stanley := insertNamedPerson(t, pool, "Stanley", "Jean-Louis")
	var member uuid.UUID
	require.NoError(t, pool.QueryRow(t.Context(), `INSERT INTO users (email, role, person_id) VALUES ('stanley@example.com', 'member', $1) RETURNING id`, stanley).Scan(&member))
	unlink, err := pool.Begin(t.Context())
	require.NoError(t, err)
	t.Cleanup(func() { _ = unlink.Rollback(context.Background()) })
	_, err = unlink.Exec(t.Context(), `UPDATE users SET person_id = NULL WHERE id = $1`, member)
	require.NoError(t, err)
	var unlinkPID int
	require.NoError(t, unlink.QueryRow(t.Context(), `SELECT pg_backend_pid()`).Scan(&unlinkPID))

	done := make(chan error, 1)
	go func() {
		done <- svc.Suggest(t.Context(), member, stanley, AccessRequestInput{FirstName: "Kervens", LastName: "Pluviose", BirthDate: new("1990-03-14"), Email: "kervens@example.com"})
	}()
	require.Eventually(t, func() bool {
		var waiting int
		require.NoError(t, pool.QueryRow(t.Context(), `SELECT count(*) FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))`, unlinkPID).Scan(&waiting))
		return waiting == 1
	}, 10*time.Second, 10*time.Millisecond, "the suggestion waits on the login")
	require.NoError(t, unlink.Commit(t.Context()))

	require.ErrorIs(t, <-done, ErrNotLinked)
	assert.Zero(t, countRows(t, pool, `SELECT count(*) FROM access_requests`))
}

func TestTwentySuggestionsADay(t *testing.T) {
	pool := testdb.MigratedPool(t, database.MigrateUp)
	svc := NewAccessRequests(pool)
	stanley := insertNamedPerson(t, pool, "Stanley", "Jean-Louis")
	var member uuid.UUID
	require.NoError(t, pool.QueryRow(t.Context(), `INSERT INTO users (email, role, person_id) VALUES ('stanley@example.com', 'member', $1) RETURNING id`, stanley).Scan(&member))

	for i := range suggestionsPerDay + 1 {
		require.NoError(t, svc.Suggest(t.Context(), member, stanley, AccessRequestInput{FirstName: "Relative", LastName: "Pluviose", BirthDate: new("1990-03-14"), Email: fmt.Sprintf("relative%d@example.com", i)}))
	}

	assert.Equal(t, suggestionsPerDay, countRows(t, pool, `SELECT count(*) FROM access_requests`), "the 21st is dropped")
}

func TestASuggestedInviteIsFromTheMember(t *testing.T) {
	tests := []struct {
		name              string
		suggesterDisabled bool
		suggesterUnlinked bool
		fromAdmin         bool
		wantSubject       string
	}{
		{name: "from the member who suggested them", wantSubject: "Stanley invited you to the family hub"},
		{name: "from the admin when the member can't send one", suggesterDisabled: true, wantSubject: "Maya invited you to the family hub"},
		{name: "from whoever the admin picks", fromAdmin: true, wantSubject: "Maya invited you to the family hub"},
		{name: "from the admin once the member is unlinked", suggesterUnlinked: true, wantSubject: "Maya invited you to the family hub"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			pool := testdb.MigratedPool(t, database.MigrateUp)
			maya, stanley := insertNamedPerson(t, pool, "Maya", "Pluviose"), insertNamedPerson(t, pool, "Stanley", "Jean-Louis")
			kervens := insertNamedPerson(t, pool, "Kervens", "Pluviose")
			var admin, member uuid.UUID
			require.NoError(t, pool.QueryRow(t.Context(), `INSERT INTO users (email, role, person_id, password_hash, password_changed_at)
				VALUES ('admin@example.com', 'admin', $1, 'hash', now()) RETURNING id`, maya).Scan(&admin))
			require.NoError(t, pool.QueryRow(t.Context(), `INSERT INTO users (email, role, person_id, password_hash, password_changed_at, disabled_at)
				VALUES ('stanley@example.com', 'member', $1, 'hash', now(), CASE WHEN $2 THEN now() END) RETURNING id`,
				stanley, tt.suggesterDisabled).Scan(&member))
			require.NoError(t, NewAccessRequests(pool).Suggest(t.Context(), member, stanley,
				AccessRequestInput{FirstName: "Kervens", LastName: "Pluviose", BirthDate: new("1990-03-14"), Email: "kervens@example.com"}))
			var request uuid.UUID
			require.NoError(t, pool.QueryRow(t.Context(), `SELECT id FROM access_requests`).Scan(&request))
			if tt.suggesterUnlinked {
				_, err := pool.Exec(t.Context(), `UPDATE users SET person_id = NULL WHERE id = $1`, member)
				require.NoError(t, err)
			}
			mailer := mailmocks.NewMailer(t)
			var sent mail.Message
			mailer.EXPECT().Send(mock.Anything, mock.Anything).Run(func(_ context.Context, m mail.Message) { sent = m }).Return(nil).Once()
			in := InviteInput{Email: "kervens@example.com", Role: auth.RoleMember, PersonID: kervens, SentBy: admin, AccessRequestID: &request}
			if tt.fromAdmin {
				in.FromPersonID = &maya
			}

			_, err := NewUsers(pool, mailer, testBaseURL).Invite(t.Context(), in)

			require.NoError(t, err)
			assert.Equal(t, tt.wantSubject, sent.Subject)
		})
	}
}
