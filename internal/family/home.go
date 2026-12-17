package family

import (
	"cmp"
	"context"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"

	"github.com/kdelpe/family-hub/internal/database/gen"
)

const (
	// birthdayWindow is how many days ahead Coming up looks, from today (§5.3).
	birthdayWindow = 14
	newcomerWindow = 30 * 24 * time.Hour
	maxNewcomers   = 20
)

// Home is what the home page's cards show (design-notes §4.1).
type Home struct {
	Birthdays []Birthday
	Newcomers []Newcomer
	Counts    Counts
}

// Counts are the hero's numbers: everyone in the tree, the longest parent line, and who was added since the
// first of this month in the family's timezone.
type Counts struct {
	People       int
	Generations  int
	NewThisMonth int
}

// Birthday is a coming birthday: its date this year (or next) and how many days away, never the birth year.
type Birthday struct {
	ID            uuid.UUID
	FirstName     string
	LastName      *string
	Nickname      *string
	On            time.Time
	InDays        int
	AvatarMediaID *uuid.UUID
}

// Newcomer is someone added to the tree recently.
type Newcomer struct {
	ID            uuid.UUID
	FirstName     string
	LastName      *string
	Nickname      *string
	AddedAt       time.Time
	AvatarMediaID *uuid.UUID
}

// Home reads the birthdays coming up and the people added lately, other than the viewer. Today is now's date
// in loc, the family's timezone (APP_TIMEZONE), so everyone sees the same list.
func (s *Service) Home(ctx context.Context, viewer Viewer, now time.Time, loc *time.Location) (Home, error) {
	var home Home
	err := s.read(ctx, "home", func(q *gen.Queries) error {
		days := birthdayDays(now.In(loc))
		monthDays := make([]string, 0, len(days))
		for md := range days {
			monthDays = append(monthDays, md)
		}
		born, err := q.BirthdaysOn(ctx, monthDays)
		if err != nil {
			return fmt.Errorf("birthdays on: %w", err)
		}
		for _, b := range born {
			on := days[b.MonthDay]
			home.Birthdays = append(home.Birthdays, Birthday{ID: b.ID, FirstName: b.FirstName, LastName: b.LastName, Nickname: b.Nickname, On: on.date, InDays: on.in, AvatarMediaID: b.AvatarMediaID})
		}
		slices.SortFunc(home.Birthdays, func(a, b Birthday) int {
			return cmp.Or(cmp.Compare(a.InDays, b.InDays), cmp.Compare(a.FirstName, b.FirstName), cmp.Compare(deref(a.LastName), deref(b.LastName)))
		})
		added, err := q.AddedSince(ctx, gen.AddedSinceParams{Since: now.Add(-newcomerWindow), ViewerPersonID: viewer.PersonID, MaxPeople: maxNewcomers})
		if err != nil {
			return fmt.Errorf("added since: %w", err)
		}
		for _, a := range added {
			home.Newcomers = append(home.Newcomers, Newcomer{ID: a.ID, FirstName: a.FirstName, LastName: a.LastName, Nickname: a.Nickname, AddedAt: a.CreatedAt, AvatarMediaID: a.AvatarMediaID})
		}
		local := now.In(loc)
		counts, err := q.FamilyCounts(ctx, time.Date(local.Year(), local.Month(), 1, 0, 0, 0, 0, loc))
		if err != nil {
			return fmt.Errorf("family counts: %w", err)
		}
		home.Counts = Counts{People: int(counts.People), Generations: int(counts.Generations), NewThisMonth: int(counts.AddedSince)}
		return nil
	})
	if err != nil {
		return Home{}, err
	}
	return home, nil
}

type birthdayDay struct {
	date time.Time
	in   int
}

// birthdayDays maps each birthday ("MM-DD") that falls from today through birthdayWindow days out to that date.
func birthdayDays(today time.Time) map[string]birthdayDay {
	start := time.Date(today.Year(), today.Month(), today.Day(), 0, 0, 0, 0, time.UTC)
	days := make(map[string]birthdayDay, birthdayWindow+2)
	for i := range birthdayWindow + 1 {
		d := start.AddDate(0, 0, i)
		for _, md := range BirthdaysOnKeys(d) {
			days[md] = birthdayDay{date: d, in: i}
		}
	}
	return days
}

// BirthdaysOnKeys is the birthdays ("MM-DD") that fall on day. In a common year February 28 also stands for
// February 29 (§5.3).
func BirthdaysOnKeys(day time.Time) []string {
	if day.Month() == time.February && day.Day() == 28 && !isLeap(day.Year()) {
		return []string{"02-28", "02-29"}
	}
	return []string{day.Format("01-02")}
}

func isLeap(year int) bool {
	return year%4 == 0 && (year%100 != 0 || year%400 == 0)
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}
