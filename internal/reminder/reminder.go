// Package reminder sends the daily reminder email (architecture §5.3): today's birthdays, events a week away
// and, for admins, access requests waiting.
package reminder

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/rs/zerolog"

	"github.com/kdelpe/family-hub/internal/auth"
	"github.com/kdelpe/family-hub/internal/database/gen"
	"github.com/kdelpe/family-hub/internal/family"
	"github.com/kdelpe/family-hub/internal/mail"
)

const (
	sendHour = 8
	// A restart after noon skips the day rather than mail people in the evening.
	lastSendHour  = 12
	retryEvery    = 15 * time.Minute
	eventLeadDays = 7
	keepSendsFor  = 30
)

var (
	errPastNoon = errors.New("past noon; the rest of today's reminder emails are skipped")
	// errTryAgain marks a run that left emails owed which a later try can still send.
	errTryAgain = errors.New("some reminder emails are owed")
)

const releaseTimeout = 5 * time.Second

type Reminders struct {
	q       *gen.Queries
	mailer  mail.Mailer
	baseURL string
	loc     *time.Location
	now     func() time.Time
}

func New(pool *pgxpool.Pool, mailer mail.Mailer, baseURL string, loc *time.Location) *Reminders {
	return &Reminders{q: gen.New(pool), mailer: mailer, baseURL: baseURL, loc: loc, now: time.Now}
}

// Run sends each day's email at sendHour in the family's timezone until ctx is canceled. Emails still owed
// are tried again every retryEvery until noon.
func (r *Reminders) Run(ctx context.Context) {
	for {
		var owed bool
		if now := r.now().In(r.loc); inSendWindow(now) {
			if err := r.sendDaySafely(ctx, now); err != nil && ctx.Err() == nil {
				owed = errors.Is(err, errTryAgain)
				zerolog.Ctx(ctx).Warn().Err(err).Msg("reminder emails")
			}
		}
		timer := time.NewTimer(nextWait(r.now().In(r.loc), owed))
		select {
		case <-ctx.Done():
			timer.Stop()
			return
		case <-timer.C:
		}
	}
}

func inSendWindow(now time.Time) bool {
	return now.Hour() >= sendHour && now.Hour() < lastSendHour
}

// sendDaySafely keeps a panic in one day's run from taking the whole server down with it. Those not yet claimed
// are still owed; the one being sent keeps its claim, so a retry never mails them twice.
func (r *Reminders) sendDaySafely(ctx context.Context, now time.Time) (err error) {
	defer func() {
		if p := recover(); p != nil {
			err = fmt.Errorf("%w: reminder run panicked: %v", errTryAgain, p)
		}
	}()
	return r.SendDay(ctx, now)
}

func nextWait(now time.Time, owed bool) time.Duration {
	if owed && inSendWindow(now.Add(retryEvery)) {
		return retryEvery
	}
	return untilNextSend(now)
}

func untilNextSend(now time.Time) time.Duration {
	next := time.Date(now.Year(), now.Month(), now.Day(), sendHour, 0, 0, 0, now.Location())
	if !now.Before(next) {
		next = time.Date(now.Year(), now.Month(), now.Day()+1, sendHour, 0, 0, 0, now.Location())
	}
	return next.Sub(now)
}

// SendDay emails everyone who wants it and hasn't had now's date yet. Each login is claimed just before its
// send and given back if the send fails for a reason that may pass, so calling it again mails only those owed.
func (r *Reminders) SendDay(ctx context.Context, now time.Time) error {
	local := now.In(r.loc)
	day := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, time.UTC)
	if err := r.q.DeleteOldReminderSends(ctx, day.AddDate(0, 0, -keepSendsFor)); err != nil {
		zerolog.Ctx(ctx).Warn().Err(err).Msg("delete old reminder sends")
	}
	news, err := r.gather(ctx, day)
	if err != nil {
		return fmt.Errorf("%w: %w", errTryAgain, err)
	}
	recipients, err := r.q.ReminderRecipients(ctx, day)
	if err != nil {
		return fmt.Errorf("%w: reminder recipients: %w", errTryAgain, err)
	}
	var errs []error
	for _, rc := range recipients {
		// Stop between sends on shutdown: those not yet claimed go out after the restart.
		if ctx.Err() != nil {
			return errors.Join(append(errs, ctx.Err())...)
		}
		if !inSendWindow(r.now().In(r.loc)) {
			return errors.Join(append(errs, errPastNoon)...)
		}
		msg, ok := compose(r.baseURL, r.loc, recipientOf(rc), news)
		if !ok {
			continue
		}
		claimed, err := r.q.ClaimReminder(ctx, gen.ClaimReminderParams{Day: day, UserID: rc.ID, Email: rc.Email, Role: rc.Role})
		if err != nil {
			errs = append(errs, fmt.Errorf("%w: claim reminder for user %s: %w", errTryAgain, rc.ID, err))
			continue
		}
		if claimed == 0 {
			continue
		}
		// Not canceled by a shutdown: a send underway finishes (Send has its own timeout), the rest wait for the restart.
		if err := r.mailer.Send(context.WithoutCancel(ctx), msg); err != nil {
			errs = append(errs, fmt.Errorf("send to user %s: %w", rc.ID, err))
			// Kept once any of the message may have reached the server (a missed day beats a second copy) or the
			// address itself was refused.
			if !errors.Is(err, mail.ErrNotSent) || errors.Is(err, mail.ErrRecipientRefused) {
				continue
			}
			// Not canceled with ctx, so a shutdown mid-send still frees the claim for the restart.
			releaseCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), releaseTimeout)
			releaseErr := r.q.ReleaseReminder(releaseCtx, gen.ReleaseReminderParams{Day: day, UserID: rc.ID})
			cancel()
			if releaseErr != nil {
				errs = append(errs, fmt.Errorf("release reminder for user %s: %w", rc.ID, releaseErr))
			} else {
				errs = append(errs, errTryAgain)
			}
			// The rest would fail the same way, each after its own timeout: leave them for the retry.
			if errors.Is(err, mail.ErrServerUnusable) {
				return errors.Join(append(errs, errTryAgain)...)
			}
		}
	}
	return errors.Join(errs...)
}

func (r *Reminders) gather(ctx context.Context, day time.Time) (news, error) {
	n := news{today: day}
	born, err := r.q.BirthdaysOn(ctx, family.BirthdaysOnKeys(day))
	if err != nil {
		return news{}, fmt.Errorf("birthdays on: %w", err)
	}
	for _, b := range born {
		n.birthdays = append(n.birthdays, person{id: b.ID, first: shownFirst(b.FirstName, b.Nickname), name: displayName(b.FirstName, b.LastName, b.Nickname)})
	}
	slices.SortFunc(n.birthdays, func(a, b person) int { return cmp.Compare(a.name, b.name) })
	n.eventDay = day.AddDate(0, 0, eventLeadDays)
	events, err := r.q.EventsOn(ctx, n.eventDay)
	if err != nil {
		return news{}, fmt.Errorf("events on: %w", err)
	}
	for _, e := range events {
		n.events = append(n.events, event{title: mail.OneLine(e.Title), location: mail.OneLine(deref(e.Location))})
	}
	requests, err := r.q.PendingAccessRequests(ctx, maxRequestsListed)
	if err != nil {
		return news{}, fmt.Errorf("pending access requests: %w", err)
	}
	for _, q := range requests {
		n.waiting = int(q.Waiting)
		related := make([]string, 0, len(q.RelatedNames))
		for _, name := range q.RelatedNames {
			related = append(related, mail.OneLine(name))
		}
		n.requests = append(n.requests, request{name: mail.OneLine(q.FullName), relationship: deref(q.Relationship), relatedNames: related, askedAt: q.CreatedAt})
	}
	return n, nil
}

func recipientOf(rc gen.ReminderRecipientsRow) recipient {
	return recipient{email: rc.Email, admin: rc.Role == auth.RoleAdmin, stopToken: rc.EmailStopToken, personID: rc.PersonID, firstName: shownFirst(deref(rc.FirstName), rc.Nickname)}
}

// shownFirst is the name the family calls someone by: their nickname, else their first name.
func shownFirst(first string, nickname *string) string {
	if n := mail.OneLine(deref(nickname)); n != "" {
		return n
	}
	return mail.OneLine(first)
}

// displayName is how the app writes a name in a line of text: Jean-Robert Pluviose “Ti Bob”.
func displayName(first string, last, nickname *string) string {
	name := mail.OneLine(auth.FullName(first, last))
	if n := mail.OneLine(deref(nickname)); n != "" {
		name += " “" + n + "”"
	}
	return name
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

type news struct {
	today     time.Time
	birthdays []person
	eventDay  time.Time
	events    []event
	requests  []request
	waiting   int
}

type person struct {
	id    uuid.UUID
	first string
	name  string
}

type event struct {
	title    string
	location string
}

type request struct {
	name         string
	relationship string
	relatedNames []string
	askedAt      time.Time
}

type recipient struct {
	email     string
	admin     bool
	stopToken uuid.UUID
	personID  *uuid.UUID
	firstName string
}
