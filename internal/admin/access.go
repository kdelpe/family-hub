package admin

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/kdelpe/family-hub/internal/auth"
	"github.com/kdelpe/family-hub/internal/database"
	"github.com/kdelpe/family-hub/internal/database/gen"
	"github.com/kdelpe/family-hub/internal/names"
	"github.com/kdelpe/family-hub/internal/ratelimit"
	"golang.org/x/text/cases"
	"golang.org/x/text/language"
	"golang.org/x/text/unicode/norm"
)

const (
	// Every request counts, not just failures; over the limit the form still answers the same (§5).
	accessRequestsPerEmail       = 5
	accessRequestsPerEmailWindow = time.Hour

	// Counts stored suggestions; a repeat for an email already pending is free.
	suggestionsPerDay = 20

	maxRequestName  = 200
	maxPersonName   = 100
	maxRelatedNames = 4
	maxRequestNote  = 2000
)

// The form's list (design-notes §3.2); the server keeps to it so the queue reads the same for every request.
var relationships = []string{
	"daughter", "son", "grandchild", "sister", "brother", "niece or nephew", "cousin",
	"wife, husband or partner", "mother or father", "other relative",
}

var (
	ErrInvalidAccessRequest  = errors.New("invalid access request")
	ErrAccessRequestNotFound = errors.New("access request not found")
	// ErrAccessRequestState is a decline or approval of a request that isn't pending, or a reopen of one not declined.
	ErrAccessRequestState = errors.New("access request can't change that way")
	ErrNotLinked          = errors.New("your login isn't linked to anyone in the tree yet")
	// ErrRelinked is a suggestion made as someone the login is no longer linked to: an admin relinked it meanwhile.
	ErrRelinked = errors.New("your login is linked to someone else now")
)

// AccessRequestInput is the public form (someone asking for an invitation) or a member's suggestion.
type AccessRequestInput struct {
	FirstName    string
	MiddleName   *string
	MaidenName   *string
	LastName     string
	Nickname     *string
	BirthDate    *string // YYYY-MM-DD
	Email        string
	Side         *string
	Relationship *string
	RelatedNames []string
	Note         *string
}

// AccessRequest is one entry in the admins' Requests queue.
type AccessRequest struct {
	ID       uuid.UUID
	FullName string
	// Empty on requests made before the form asked for each name and the birthday.
	FirstName    *string
	MiddleName   *string
	MaidenName   *string
	LastName     *string
	Nickname     *string
	BirthDate    *string
	Email        string
	Side         *string
	Relationship *string
	RelatedNames []RelatedName
	Note         *string
	Source       string
	SuggestedBy  *PersonName
	Status       string
	ReviewedAt   *time.Time
	CreatedAt    time.Time
}

// RelatedName is a name as typed, with the person in the tree it most likely means, if any.
type RelatedName struct {
	Name  string
	Match *PersonName
}

type PersonName struct {
	PersonID uuid.UUID
	Name     string
	Nickname *string
}

type AccessRequests struct {
	pool     *pgxpool.Pool
	perEmail *ratelimit.Limiter
}

func NewAccessRequests(pool *pgxpool.Pool) *AccessRequests {
	return &AccessRequests{pool: pool, perEmail: ratelimit.New(accessRequestsPerEmail, accessRequestsPerEmailWindow)}
}

// Submit stores a request for an invitation. Whatever happens after the input checks, the caller answers the
// same way: a repeat while one is pending, or an address over its limit, stores nothing. The handler drops
// bots (the honeypot) before this.
func (s *AccessRequests) Submit(ctx context.Context, in AccessRequestInput) error {
	r, err := normalizeRequest(in, true)
	if err != nil {
		return err
	}
	q := gen.New(s.pool)
	// A repeat is dropped without spending the address's budget, so a stranger's repeats can't use it up.
	pending, err := q.PendingAccessRequestExists(ctx, r.Email)
	if err != nil {
		return fmt.Errorf("check pending request: %w", err)
	}
	if pending {
		return nil
	}
	// Trimmed from a body of up to 1 MiB: a copy, so the limiter key doesn't keep the whole body alive.
	key := strings.Clone(r.Email)
	if ok, _ := s.perEmail.Take(key); !ok {
		return nil
	}
	n, err := q.CreateAccessRequest(ctx, r.params("self", nil))
	// Only a stored request spends the budget: a concurrent repeat that lost the race gets its token back.
	if err != nil || n == 0 {
		s.perEmail.Refund(key)
	}
	if err != nil {
		return fmt.Errorf("create access request: %w", err)
	}
	return nil
}

// List is the Requests queue: pending first, then those declined in the last 90 days, which can be reopened.
func (s *AccessRequests) List(ctx context.Context) ([]AccessRequest, error) {
	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		return nil, fmt.Errorf("begin list access requests: %w", err)
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	q := gen.New(tx)
	rows, err := q.ListAccessRequests(ctx)
	if err != nil {
		return nil, fmt.Errorf("list access requests: %w", err)
	}
	matches, err := matchNames(ctx, q, rows)
	if err != nil {
		return nil, err
	}
	requests := make([]AccessRequest, 0, len(rows))
	for _, row := range rows {
		names := make([]RelatedName, len(row.RelatedNames))
		for i, n := range row.RelatedNames {
			names[i] = RelatedName{Name: n, Match: matches[n]}
		}
		r := AccessRequest{
			ID: row.ID, FullName: row.FullName, FirstName: row.FirstName, MiddleName: row.MiddleName, MaidenName: row.MaidenName, LastName: row.LastName,
			Nickname: row.Nickname, BirthDate: formatDate(row.BirthDate), Email: row.Email, Side: row.Side, Relationship: row.Relationship,
			RelatedNames: names, Note: row.Note, Source: row.Source, Status: row.Status, ReviewedAt: row.ReviewedAt, CreatedAt: row.CreatedAt,
		}
		if row.SuggesterPersonID != nil && row.SuggesterFirstName != nil {
			r.SuggestedBy = &PersonName{PersonID: *row.SuggesterPersonID, Name: auth.FullName(*row.SuggesterFirstName, row.SuggesterLastName),
				Nickname: row.SuggesterNickname}
		}
		requests = append(requests, r)
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, fmt.Errorf("commit list access requests: %w", err)
	}
	return requests, nil
}

// Suggest is a member suggesting a relative: an access request from them, answered like the public form.
// Past the input checks it stores nothing for a repeat while one is pending or past 20 a day (§5), and the
// caller answers the same either way. asPerson is who the form was filled in as: a login relinked since is refused.
func (s *AccessRequests) Suggest(ctx context.Context, userID, asPerson uuid.UUID, in AccessRequestInput) error {
	// A member may not know a relative's birthday; someone asking for themselves does.
	r, err := normalizeRequest(in, false)
	if err != nil {
		return err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin suggestion: %w", err)
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	q := gen.New(tx)
	// The queue names who suggested someone by their place in the tree, so the login must be someone in it now.
	personID, err := q.LockUserLink(ctx, userID)
	if err != nil {
		return fmt.Errorf("lock suggester: %w", err)
	}
	if personID == nil {
		return ErrNotLinked
	}
	inTree, err := q.CountPersonsInTree(ctx, []uuid.UUID{*personID})
	if err != nil {
		return fmt.Errorf("check suggester: %w", err)
	}
	if inTree == 0 {
		return ErrNotLinked
	}
	if *personID != asPerson {
		return ErrRelinked
	}
	// Only after the link is checked: a 202 for a pending email but a 403 otherwise would tell which have one.
	pending, err := q.PendingAccessRequestExists(ctx, r.Email)
	if err != nil {
		return fmt.Errorf("check pending request: %w", err)
	}
	if pending {
		return nil
	}
	if err := q.LockSuggester(ctx, userID); err != nil {
		return fmt.Errorf("lock suggester: %w", err)
	}
	n, err := q.SuggestionsToday(ctx, &userID)
	if err != nil {
		return fmt.Errorf("count suggestions: %w", err)
	}
	if n >= suggestionsPerDay {
		return nil
	}
	if _, err := q.CreateAccessRequest(ctx, r.params("member_suggestion", &userID)); err != nil {
		return fmt.Errorf("create suggestion: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit suggestion: %w", err)
	}
	return nil
}

// Decline quietly sets a pending request aside; nobody is told (§5).
func (s *AccessRequests) Decline(ctx context.Context, adminID, id uuid.UUID) error {
	q := gen.New(s.pool)
	n, err := q.DeclineAccessRequest(ctx, gen.DeclineAccessRequestParams{ID: id, ReviewedBy: &adminID})
	if err != nil {
		return fmt.Errorf("decline access request: %w", err)
	}
	return changed(ctx, q, id, n, "only a pending request can be declined")
}

// Reopen undoes a decline. It's refused while another request for that email is pending.
func (s *AccessRequests) Reopen(ctx context.Context, id uuid.UUID) error {
	q := gen.New(s.pool)
	n, err := q.ReopenAccessRequest(ctx, id)
	if database.IsUniqueViolation(err, "uq_access_requests_pending_email") {
		return fmt.Errorf("%w: another request for that email is pending; decline or approve that one instead", ErrAccessRequestState)
	}
	if err != nil {
		return fmt.Errorf("reopen access request: %w", err)
	}
	return changed(ctx, q, id, n, "only a declined request can be reopened")
}

func changed(ctx context.Context, q *gen.Queries, id uuid.UUID, n int64, refused string) error {
	if n == 1 {
		return nil
	}
	exists, err := q.AccessRequestExists(ctx, id)
	if err != nil {
		return fmt.Errorf("check access request: %w", err)
	}
	if !exists {
		return ErrAccessRequestNotFound
	}
	return fmt.Errorf("%w: %s", ErrAccessRequestState, refused)
}

// lockRequest holds the pending request an invite answers until the invite commits, and gives the suggesting
// member's person now, if any, with their login held too.
func lockRequest(ctx context.Context, q *gen.Queries, id uuid.UUID) (*uuid.UUID, error) {
	suggester, err := q.LockPendingAccessRequest(ctx, id)
	if err == nil {
		if suggester == nil {
			return nil, nil
		}
		person, err := q.LockUserLink(ctx, *suggester)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil
		}
		if err != nil {
			return nil, fmt.Errorf("lock suggester: %w", err)
		}
		return person, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return nil, fmt.Errorf("lock access request: %w", err)
	}
	exists, err := q.AccessRequestExists(ctx, id)
	if err != nil {
		return nil, fmt.Errorf("check access request: %w", err)
	}
	if !exists {
		return nil, fmt.Errorf("%w: no such access request", ErrInvalidAccessRequest)
	}
	return nil, fmt.Errorf("%w: only a pending request can be approved", ErrAccessRequestState)
}

// matchNames finds the closest person to every distinct name in the queue, in one query.
func matchNames(ctx context.Context, q *gen.Queries, rows []gen.ListAccessRequestsRow) (map[string]*PersonName, error) {
	var typed []string
	for _, row := range rows {
		for _, n := range row.RelatedNames {
			if !slices.Contains(typed, n) {
				typed = append(typed, n)
			}
		}
	}
	matches := map[string]*PersonName{}
	if len(typed) == 0 {
		return matches, nil
	}
	found, err := q.MatchRelatedNames(ctx, typed)
	if err != nil {
		return nil, fmt.Errorf("match related names: %w", err)
	}
	for _, m := range found {
		matches[typed[m.Idx]] = &PersonName{PersonID: m.PersonID, Name: auth.FullName(m.FirstName, m.LastName), Nickname: m.Nickname}
	}
	return matches, nil
}

// request is a checked AccessRequestInput.
type request struct {
	AccessRequestInput
	birthDate *time.Time
}

func (r request) params(source string, suggestedBy *uuid.UUID) gen.CreateAccessRequestParams {
	// As completeName (web/src/lib/names.ts) reads a profile heading: a maiden name already given as the middle or last name isn't said twice.
	maiden := deref(r.MaidenName)
	if maiden != "" && (foldName(maiden) == foldName(deref(r.MiddleName)) || foldName(maiden) == foldName(r.LastName)) {
		maiden = ""
	}
	full := strings.Join(slices.DeleteFunc([]string{r.FirstName, deref(r.MiddleName), maiden, r.LastName}, func(s string) bool { return s == "" }), " ")
	return gen.CreateAccessRequestParams{
		FullName: full, FirstName: &r.FirstName, MiddleName: r.MiddleName, MaidenName: r.MaidenName, LastName: &r.LastName, Nickname: r.Nickname,
		BirthDate: r.birthDate, Email: r.Email, Side: r.Side, Relationship: r.Relationship, RelatedNames: r.RelatedNames,
		Note: r.Note, Source: source, SuggestedBy: suggestedBy,
	}
}

// foldName matches foldName in web/src/lib/names.ts: accents and case dropped, anything but letters and digits a space.
// The whole string is lowercased at once, as JavaScript does, so a Greek final sigma folds the same on both sides.
func foldName(s string) string {
	var b strings.Builder
	for _, r := range cases.Lower(language.Und).String(norm.NFD.String(s)) {
		switch {
		case unicode.Is(unicode.M, r):
		case unicode.IsLetter(r) || unicode.IsDigit(r):
			b.WriteRune(r)
		default:
			b.WriteRune(' ')
		}
	}
	return strings.Join(strings.Fields(b.String()), " ")
}

func normalizeRequest(in AccessRequestInput, needBirthday bool) (request, error) {
	r := request{AccessRequestInput: AccessRequestInput{Email: auth.NormalizeEmail(in.Email), Side: in.Side, Relationship: in.Relationship}}
	if !auth.ValidEmail(r.Email) {
		return r, invalidRequest("the email must be an address like name@example.com")
	}
	var ok bool
	if r.FirstName, ok = formLine(in.FirstName, maxPersonName); !ok || r.FirstName == "" {
		return r, invalidRequest(fmt.Sprintf("the first name must be one line of 1 to %d characters", maxPersonName))
	}
	if r.LastName, ok = formLine(in.LastName, maxPersonName); !ok || r.LastName == "" {
		return r, invalidRequest(fmt.Sprintf("the last name must be one line of 1 to %d characters", maxPersonName))
	}
	if r.MiddleName, ok = optionalLine(in.MiddleName, maxPersonName); !ok {
		return r, invalidRequest(fmt.Sprintf("the middle name must be one line of at most %d characters", maxPersonName))
	}
	if r.MaidenName, ok = optionalLine(in.MaidenName, maxPersonName); !ok {
		return r, invalidRequest(fmt.Sprintf("the maiden name must be one line of at most %d characters", maxPersonName))
	}
	if r.Nickname, ok = optionalLine(in.Nickname, maxPersonName); !ok {
		return r, invalidRequest(fmt.Sprintf("the nickname must be one line of at most %d characters", maxPersonName))
	}
	r.FirstName, r.LastName = names.CapitalizeLowercase(r.FirstName), names.CapitalizeLowercase(r.LastName)
	for _, part := range []*string{r.MiddleName, r.MaidenName, r.Nickname} {
		if part != nil {
			*part = names.CapitalizeLowercase(*part)
		}
	}
	if in.BirthDate != nil && strings.TrimSpace(*in.BirthDate) != "" {
		born, err := time.Parse(time.DateOnly, strings.TrimSpace(*in.BirthDate))
		if err != nil {
			return r, invalidRequest("the birthday must be a date like 1990-03-14")
		}
		// A day of grace: it can already be tomorrow where they are (as for a person's birthday).
		if born.After(time.Now().AddDate(0, 0, 1)) {
			return r, invalidRequest("the birthday can't be in the future")
		}
		if born.Year() < 1900 {
			return r, invalidRequest("the birthday must be in 1900 or later")
		}
		r.birthDate, r.BirthDate = &born, new(born.Format(time.DateOnly))
	} else if needBirthday {
		return r, invalidRequest("a birthday is required")
	}
	if r.Side != nil && !slices.Contains([]string{"first", "second", "married_in"}, *r.Side) {
		return r, invalidRequest("side must be first, second or married_in")
	}
	if r.Relationship != nil && !slices.Contains(relationships, *r.Relationship) {
		return r, invalidRequest("relationship must be one from the form's list")
	}
	for _, n := range in.RelatedNames {
		name, ok := formLine(n, maxRequestName)
		if !ok {
			return r, invalidRequest(fmt.Sprintf("each name must be one line of at most %d characters", maxRequestName))
		}
		if name != "" {
			r.RelatedNames = append(r.RelatedNames, names.CapitalizeLowercase(name))
		}
	}
	if len(r.RelatedNames) > maxRelatedNames {
		return r, invalidRequest(fmt.Sprintf("at most %d names", maxRelatedNames))
	}
	if r.RelatedNames == nil {
		r.RelatedNames = []string{}
	}
	if in.Note != nil {
		note := strings.TrimSpace(strings.ReplaceAll(*in.Note, "\r\n", "\n"))
		if !utf8.ValidString(note) || strings.ContainsFunc(note, func(c rune) bool { return unicode.IsControl(c) && c != '\n' && c != '\t' }) {
			return r, invalidRequest("the note contains a character that isn't allowed")
		}
		if utf8.RuneCountInString(note) > maxRequestNote {
			return r, invalidRequest(fmt.Sprintf("the note must be at most %d characters", maxRequestNote))
		}
		if note != "" {
			r.Note = &note
		}
	}
	return r, nil
}

// optionalLine is formLine for a field that may be left out; blank becomes nil.
func optionalLine(s *string, limit int) (*string, bool) {
	if s == nil {
		return nil, true
	}
	line, ok := formLine(*s, limit)
	if !ok || line == "" {
		return nil, ok
	}
	return &line, true
}

func formatDate(d *time.Time) *string {
	if d == nil {
		return nil
	}
	return new(d.Format(time.DateOnly))
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

// formLine trims s and reports whether it's valid text of at most limit characters on one line.
func formLine(s string, limit int) (string, bool) {
	s = strings.TrimSpace(s)
	return s, utf8.ValidString(s) && !strings.ContainsFunc(s, unicode.IsControl) && utf8.RuneCountInString(s) <= limit
}

func invalidRequest(msg string) error {
	return fmt.Errorf("%w: %s", ErrInvalidAccessRequest, msg)
}
