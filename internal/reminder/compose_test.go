package reminder

import (
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const base = "https://family.example.com"

var (
	eastern   = mustLoad("America/New_York")
	stopToken = uuid.MustParse("0198a3c4-0000-4000-8000-000000000001")
	darlineID = uuid.MustParse("0198a3c4-0000-7000-8000-00000000000d")
	eventDay  = time.Date(2026, 12, 22, 0, 0, 0, 0, time.UTC)
	newYear   = time.Date(2026, 1, 1, 15, 0, 0, 0, time.UTC)
)

func mustLoad(name string) *time.Location {
	loc, err := time.LoadLocation(name)
	if err != nil {
		panic(err)
	}
	return loc
}

func TestCompose(t *testing.T) {
	member := recipient{email: "darline@example.com", stopToken: stopToken, personID: &darlineID, firstName: "Darline"}
	admin := recipient{email: "frantz@example.com", admin: true, stopToken: stopToken, firstName: "Frantz"}
	mackenson := person{id: uuid.New(), first: "Mackenson", name: "Mackenson Pluviose"}
	rose := person{id: uuid.New(), first: "Rose", name: "Rose Pluviose"}
	reunion := event{title: "Family reunion", location: "Grandma's yard"}
	maya := request{name: "Maya Pluviose", relationship: "daughter", relatedNames: []string{"Paul Pluviose"}, askedAt: time.Date(2026, 12, 13, 15, 0, 0, 0, time.UTC)}

	tests := []struct {
		name        string
		to          recipient
		news        news
		wantSubject string
		wantLines   []string
		notWant     []string
	}{
		{
			name:        "a member's birthdays and event",
			to:          member,
			news:        news{birthdays: []person{mackenson, rose}, events: []event{reunion}, requests: []request{maya}, waiting: 1},
			wantSubject: "2 birthdays are today, and Family reunion is a week away",
			wantLines: []string{
				"Bonjou Darline,", "Birthdays today", "  • Mackenson Pluviose", "  • Rose Pluviose", "Coming up in a week",
				"  • Family reunion — Tuesday, December 22, Grandma's yard", "Wish them a happy birthday, or see what’s planned:", base,
				"You get this email on days with a birthday or an event coming up. To stop these emails, open " + base + "/emails/stop?t=" + stopToken.String() + ", or turn off Reminder emails on My profile.",
			},
			notWant: []string{"Waiting for you", "Maya"},
		},
		{
			name:        "an admin's requests come first",
			to:          admin,
			news:        news{birthdays: []person{mackenson}, requests: []request{maya, {name: "Fritz Pluviose", askedAt: newYear}}, waiting: 2},
			wantSubject: "2 access requests are waiting, and Mackenson’s birthday is today",
			wantLines: []string{
				"Bonjou Frantz,", "Waiting for you", "  • Maya Pluviose, daughter of Paul Pluviose (asked December 13)", "  • Fritz Pluviose (asked January 1)",
				"Review them: " + base + "/admin/members", "Wish them a happy birthday:",
			},
		},
		{
			name:        "only requests: no hub link line",
			to:          admin,
			news:        news{requests: []request{{name: "Fritz Pluviose", relationship: "wife, husband or partner", relatedNames: []string{"Paul", "Marie"}, askedAt: newYear}}, waiting: 1},
			wantSubject: "1 access request is waiting",
			wantLines:   []string{"  • Fritz Pluviose, partner of Paul and Marie (asked January 1)", "You get this email on days with a birthday, an event coming up or a request waiting. To stop these emails, open " + base + "/emails/stop?t=" + stopToken.String() + ", or turn off Reminder emails on My profile."},
			notWant:     []string{"Wish them", "See what’s planned"},
		},
		{
			name:        "your own birthday isn't news to you",
			to:          member,
			news:        news{birthdays: []person{{id: darlineID, first: "Darline", name: "Darline Pluviose"}, rose}},
			wantSubject: "Rose’s birthday is today",
			notWant:     []string{"Darline Pluviose"},
		},
		{
			name:        "a login linked to nobody gets a plain greeting",
			to:          recipient{email: "x@example.com", stopToken: stopToken},
			news:        news{events: []event{{title: "Christmas lunch"}}},
			wantSubject: "Christmas lunch is a week away",
			wantLines:   []string{"Bonjou,", "  • Christmas lunch — Tuesday, December 22", "See what’s planned:"},
		},
		{
			name:        "a long title is clipped in the subject only",
			to:          member,
			news:        news{events: []event{{title: strings.Repeat("a", 80)}}},
			wantSubject: strings.Repeat("a", 59) + "… is a week away",
			wantLines:   []string{"  • " + strings.Repeat("a", 80) + " — Tuesday, December 22"},
		},
		{
			name:        "past ten requests, the rest are counted",
			to:          admin,
			news:        news{requests: manyRequests(10), waiting: 12},
			wantSubject: "12 access requests are waiting",
			wantLines:   []string{"  • Person 10 (asked January 1)", "  • and 2 more"},
			notWant:     []string{"Person 11"},
		},
		{
			name:        "a request from another year shows its year",
			to:          admin,
			news:        news{requests: []request{{name: "Old Request", askedAt: time.Date(2025, 12, 20, 15, 0, 0, 0, time.UTC)}}, waiting: 1},
			wantSubject: "1 access request is waiting",
			wantLines:   []string{"  • Old Request (asked December 20, 2025)"},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			tt.news.today, tt.news.eventDay = eventDay.AddDate(0, 0, -eventLeadDays), eventDay
			msg, ok := compose(base, eastern, tt.to, tt.news)

			require.True(t, ok)
			assert.Equal(t, tt.to.email, msg.To)
			assert.Equal(t, tt.wantSubject, msg.Subject)
			lines := strings.Split(msg.Body, "\n")
			for _, want := range tt.wantLines {
				assert.Contains(t, lines, want)
			}
			for _, not := range tt.notWant {
				assert.NotContains(t, msg.Body, not)
			}
		})
	}
}

func TestComposeSkipsADayWithNothingForThem(t *testing.T) {
	tests := []struct {
		name string
		to   recipient
		news news
	}{
		{name: "nothing at all", to: recipient{email: "a@example.com"}},
		{name: "requests are for admins only", to: recipient{email: "a@example.com"}, news: news{requests: []request{{name: "Maya"}}, waiting: 1}},
		{name: "only your own birthday", to: recipient{email: "a@example.com", personID: &darlineID}, news: news{birthdays: []person{{id: darlineID, first: "Darline"}}}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			_, ok := compose(base, eastern, tt.to, tt.news)

			assert.False(t, ok)
		})
	}
}

func manyRequests(n int) []request {
	out := make([]request, n)
	for i := range out {
		out[i] = request{name: "Person " + strconv.Itoa(i+1), askedAt: newYear}
	}
	return out
}
