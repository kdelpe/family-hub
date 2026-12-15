package reminder

import (
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/kdelpe/family-hub/internal/mail"
)

const (
	maxRequestsListed = 10
	// Keeps the subject under the mailer's 200-character cap whatever a name or title holds.
	maxSubjectPart = 60
)

// The request form's wording, said the way the email reads ("partner of Paul").
var relationshipWords = map[string]string{
	"wife, husband or partner": "partner",
	"mother or father":         "parent",
}

// compose writes one recipient's email (architecture §5.3); false when there's nothing to tell them.
func compose(baseURL string, loc *time.Location, to recipient, n news) (mail.Message, bool) {
	birthdays := slices.DeleteFunc(slices.Clone(n.birthdays), func(p person) bool {
		return to.personID != nil && p.id == *to.personID
	})
	var requests []request
	waiting := 0
	if to.admin {
		requests, waiting = n.requests, n.waiting
	}
	if len(birthdays) == 0 && len(n.events) == 0 && waiting == 0 {
		return mail.Message{}, false
	}

	var subject []string
	switch waiting {
	case 0:
	case 1:
		subject = append(subject, "1 access request is waiting")
	default:
		subject = append(subject, fmt.Sprintf("%d access requests are waiting", waiting))
	}
	switch len(birthdays) {
	case 0:
	case 1:
		subject = append(subject, clip(birthdays[0].first)+"’s birthday is today")
	default:
		subject = append(subject, fmt.Sprintf("%d birthdays are today", len(birthdays)))
	}
	switch len(n.events) {
	case 0:
	case 1:
		subject = append(subject, clip(n.events[0].title)+" is a week away")
	default:
		subject = append(subject, fmt.Sprintf("%d events are a week away", len(n.events)))
	}

	var b strings.Builder
	if to.firstName != "" {
		fmt.Fprintf(&b, "Bonjou %s,\n", to.firstName)
	} else {
		b.WriteString("Bonjou,\n")
	}
	if waiting > 0 {
		b.WriteString("\nWaiting for you\n")
		for _, q := range requests {
			fmt.Fprintf(&b, "  • %s (asked %s)\n", describe(q), askedOn(q.askedAt.In(loc), n.today))
		}
		if more := waiting - len(requests); more > 0 {
			fmt.Fprintf(&b, "  • and %d more\n", more)
		}
		fmt.Fprintf(&b, "Review them: %s/admin/members\n", baseURL)
	}
	if len(birthdays) > 0 {
		b.WriteString("\nBirthdays today\n")
		for _, p := range birthdays {
			fmt.Fprintf(&b, "  • %s\n", p.name)
		}
	}
	if len(n.events) > 0 {
		b.WriteString("\nComing up in a week\n")
		for _, e := range n.events {
			line := e.title + " — " + n.eventDay.Format("Monday, January 2")
			if e.location != "" {
				line += ", " + e.location
			}
			fmt.Fprintf(&b, "  • %s\n", line)
		}
	}
	switch {
	case len(birthdays) > 0 && len(n.events) > 0:
		fmt.Fprintf(&b, "\nWish them a happy birthday, or see what’s planned:\n%s\n", baseURL)
	case len(birthdays) > 0:
		fmt.Fprintf(&b, "\nWish them a happy birthday:\n%s\n", baseURL)
	case len(n.events) > 0:
		fmt.Fprintf(&b, "\nSee what’s planned:\n%s\n", baseURL)
	}
	why := "a birthday or an event coming up"
	if to.admin {
		why = "a birthday, an event coming up or a request waiting"
	}
	fmt.Fprintf(&b, "\n—\nYou get this email on days with %s. To stop these emails, open %s/emails/stop?t=%s, or turn off Reminder emails on My profile.\n",
		why, baseURL, to.stopToken)

	return mail.Message{To: to.email, Subject: joinSubject(subject), Body: b.String()}, true
}

// describe is "Maya Pluviose, daughter of Paul Pluviose": who asked and how they're related, as they told it.
func describe(q request) string {
	if q.relationship == "" || len(q.relatedNames) == 0 {
		return q.name
	}
	word := q.relationship
	if w, ok := relationshipWords[word]; ok {
		word = w
	}
	related := joinAnd(q.relatedNames)
	if word == "other relative" {
		return q.name + ", related to " + related
	}
	return q.name + ", " + word + " of " + related
}

func joinSubject(parts []string) string {
	if len(parts) == 1 {
		return parts[0]
	}
	return strings.Join(parts[:len(parts)-1], ", ") + ", and " + parts[len(parts)-1]
}

func joinAnd(names []string) string {
	if len(names) == 1 {
		return names[0]
	}
	return strings.Join(names[:len(names)-1], ", ") + " and " + names[len(names)-1]
}

func clip(s string) string {
	r := []rune(s)
	if len(r) <= maxSubjectPart {
		return s
	}
	return string(r[:maxSubjectPart-1]) + "…"
}

// askedOn adds the year to a request from another year, so a long wait doesn't read as a recent one.
func askedOn(asked, today time.Time) string {
	if asked.Year() != today.Year() {
		return asked.Format("January 2, 2006")
	}
	return asked.Format("January 2")
}
