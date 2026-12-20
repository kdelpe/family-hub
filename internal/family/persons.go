package family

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

	"github.com/kdelpe/family-hub/internal/database/gen"
	"github.com/kdelpe/family-hub/internal/names"
)

const (
	maxNameLength  = 100
	maxPlaceLength = 200
	// A headline under the name (owner, 2026-12-20), not a life story.
	maxBioLength   = 150
	maxQueryLength = 100

	searchResults = 20
	// Only a backstop: the family will pass this as ancestry is traced, so pages read the tree or ask for a known set
	// of people by id (GetPersons), never for everyone from here.
	listResults = 5000
	// A profile's relatives fit easily; a page with more asks in batches.
	maxIDs = 100
)

var (
	ErrPersonNotFound = errors.New("person not found")
	ErrInvalidPerson  = errors.New("invalid person")
	ErrInvalidFilter  = errors.New("invalid filter")
	ErrPersonHasLogin = errors.New("this person has a login; unlink or disable it first")
	ErrNotYourProfile = errors.New("not allowed")
)

var (
	sides      = []string{"first", "second", "both", "married_in"}
	genders    = []string{"male", "female", "other", "unknown"}
	dateLayout = map[string]string{"day": time.DateOnly, "month": "2006-01", "year": "2006", "circa": "2006"}
)

// Viewer is who is asking, which decides whether a living person's birth year shows (§5.2).
type Viewer struct {
	UserID   uuid.UUID
	IsAdmin  bool
	PersonID *uuid.UUID
}

// Person is what a viewer may see: BirthDate is masked, "--MM-DD" when the year is hidden.
type Person struct {
	ID                 uuid.UUID
	FirstName          string
	MiddleName         *string
	LastName           *string
	Nickname           *string
	MaidenName         *string
	Side               *string
	BirthPlace         *string
	Gender             *string
	BirthDate          *string
	BirthDatePrecision *string
	DeathDate          *string
	DeathDatePrecision *string
	IsDeceased         bool
	Bio                *string
	// The profile picture, a ready photo; its link comes from /api/media/{id}/url.
	AvatarMediaID *uuid.UUID
}

// PersonInput is a whole person as an admin enters it. Dates are "YYYY-MM-DD", "YYYY-MM" or "YYYY" to match
// their precision; a date and its precision are given together or not at all.
type PersonInput struct {
	FirstName          string
	MiddleName         *string
	LastName           *string
	Nickname           *string
	MaidenName         *string
	Side               *string
	BirthPlace         *string
	Gender             *string
	BirthDate          *string
	BirthDatePrecision *string
	DeathDate          *string
	DeathDatePrecision *string
	IsDeceased         bool
	Bio                *string
}

// Opt is a PATCH field: Set false leaves it as it is.
type Opt[T any] struct {
	Set   bool
	Value T
}

type PersonPatch struct {
	FirstName          Opt[string]
	MiddleName         Opt[*string]
	LastName           Opt[*string]
	Nickname           Opt[*string]
	MaidenName         Opt[*string]
	Side               Opt[*string]
	BirthPlace         Opt[*string]
	Gender             Opt[*string]
	BirthDate          Opt[*string]
	BirthDatePrecision Opt[*string]
	DeathDate          Opt[*string]
	DeathDatePrecision Opt[*string]
	IsDeceased         Opt[bool]
	Bio                Opt[*string]
}

type ListInput struct {
	Query    string
	Side     string
	Deceased *bool
}

// ListPersons searches by name when Query is set (best matches first), otherwise lists everyone A–Z.
func (s *Service) ListPersons(ctx context.Context, viewer Viewer, in ListInput) ([]Person, error) {
	query, err := SearchQuery(in.Query)
	if err != nil {
		return nil, err
	}
	if in.Side != "" && !slices.Contains(sides, in.Side) {
		return nil, fmt.Errorf("%w: side must be one of %s", ErrInvalidFilter, strings.Join(sides, ", "))
	}
	maxRows := listResults
	if query != "" {
		maxRows = searchResults
	}
	rows, err := gen.New(s.pool).ListPersons(ctx, gen.ListPersonsParams{
		ViewerIsAdmin: viewer.IsAdmin, ViewerPersonID: viewer.PersonID,
		Q: query, QLike: EscapeLike(query), Side: in.Side, Deceased: in.Deceased, MaxRows: int32(maxRows),
	})
	if err != nil {
		return nil, fmt.Errorf("list persons: %w", err)
	}
	people := make([]Person, 0, len(rows))
	for _, row := range rows {
		people = append(people, toPerson(gen.GetPersonRow(row)))
	}
	return people, nil
}

func (s *Service) GetPerson(ctx context.Context, viewer Viewer, id uuid.UUID) (Person, error) {
	return get(ctx, gen.New(s.pool), viewer, id)
}

// GetPersons returns the people with these ids that the viewer may see, A–Z; unknown and deleted ones are left out.
func (s *Service) GetPersons(ctx context.Context, viewer Viewer, ids []uuid.UUID) ([]Person, error) {
	if len(ids) > maxIDs {
		return nil, fmt.Errorf("%w: ask for at most %d people at a time", ErrInvalidFilter, maxIDs)
	}
	rows, err := gen.New(s.pool).GetPersons(ctx, gen.GetPersonsParams{
		ViewerIsAdmin: viewer.IsAdmin, ViewerPersonID: viewer.PersonID, Ids: ids,
	})
	if err != nil {
		return nil, fmt.Errorf("get persons: %w", err)
	}
	people := make([]Person, 0, len(rows))
	for _, row := range rows {
		people = append(people, toPerson(gen.GetPersonRow(row)))
	}
	return people, nil
}

func get(ctx context.Context, q *gen.Queries, viewer Viewer, id uuid.UUID) (Person, error) {
	row, err := q.GetPerson(ctx, gen.GetPersonParams{ViewerIsAdmin: viewer.IsAdmin, ViewerPersonID: viewer.PersonID, ID: id})
	if errors.Is(err, pgx.ErrNoRows) {
		return Person{}, ErrPersonNotFound
	}
	if err != nil {
		return Person{}, fmt.Errorf("get person: %w", err)
	}
	return toPerson(row), nil
}

// CreatePerson is admin-only; the router checks the role.
func (s *Service) CreatePerson(ctx context.Context, createdBy uuid.UUID, in PersonInput) (Person, error) {
	f, err := normalize(in)
	if err != nil {
		return Person{}, err
	}
	var person Person
	// The created_by foreign key waits on the creator's users row, which sign-ins lock FOR UPDATE.
	err = s.write(ctx, "create person", func(q *gen.Queries) error {
		id, err := insertPerson(ctx, q, createdBy, f)
		if err != nil {
			return err
		}
		person, err = get(ctx, q, Viewer{IsAdmin: true}, id)
		return err
	})
	if err != nil {
		return Person{}, err
	}
	return person, nil
}

func insertPerson(ctx context.Context, q *gen.Queries, createdBy uuid.UUID, f fields) (uuid.UUID, error) {
	id, err := q.CreatePerson(ctx, gen.CreatePersonParams{
		FirstName: f.FirstName, MiddleName: f.MiddleName, LastName: f.LastName, Nickname: f.Nickname,
		MaidenName: f.MaidenName, Side: f.Side,
		BirthPlace: f.BirthPlace, Gender: f.Gender, BirthDate: f.birthDate, BirthDatePrecision: f.BirthDatePrecision,
		DeathDate: f.deathDate, DeathDatePrecision: f.DeathDatePrecision, IsDeceased: f.IsDeceased, Bio: f.Bio, CreatedBy: &createdBy,
	})
	if err != nil {
		return uuid.Nil, fmt.Errorf("create person: %w", err)
	}
	return id, nil
}

// UpdatePerson lets an admin change anything, and a member only their own names (maiden name too), nickname, birthday and bio (§4).
func (s *Service) UpdatePerson(ctx context.Context, viewer Viewer, id uuid.UUID, patch PersonPatch) (Person, error) {
	if !viewer.IsAdmin {
		if viewer.PersonID == nil || *viewer.PersonID != id {
			return Person{}, fmt.Errorf("%w: you can change only your own profile", ErrNotYourProfile)
		}
		own := PersonPatch{
			FirstName: patch.FirstName, MiddleName: patch.MiddleName, LastName: patch.LastName, MaidenName: patch.MaidenName, Nickname: patch.Nickname,
			BirthDate: patch.BirthDate, BirthDatePrecision: patch.BirthDatePrecision, Bio: patch.Bio,
		}
		if patch != own {
			return Person{}, fmt.Errorf("%w: members can change only their names, maiden name included, nickname, birthday and bio", ErrNotYourProfile)
		}
	}
	var person Person
	err := s.write(ctx, "update person", func(q *gen.Queries) error {
		row, err := q.LockPerson(ctx, id)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrPersonNotFound
		}
		if err != nil {
			return fmt.Errorf("lock person: %w", err)
		}
		in := patch.apply(fromRow(row))
		// A bio saved before the 150-character cap stays as it is, and mustn't block changing anything else.
		kept := in.Bio
		if !patch.Bio.Set {
			in.Bio = nil
		}
		f, err := normalize(in)
		if err != nil {
			return err
		}
		if !patch.Bio.Set {
			f.Bio = kept
		}
		err = q.UpdatePerson(ctx, gen.UpdatePersonParams{
			ID: id, FirstName: f.FirstName, MiddleName: f.MiddleName, LastName: f.LastName, Nickname: f.Nickname,
			MaidenName: f.MaidenName, Side: f.Side,
			BirthPlace: f.BirthPlace, Gender: f.Gender, BirthDate: f.birthDate, BirthDatePrecision: f.BirthDatePrecision,
			DeathDate: f.deathDate, DeathDatePrecision: f.DeathDatePrecision, IsDeceased: f.IsDeceased, Bio: f.Bio,
		})
		if err != nil {
			return fmt.Errorf("update person: %w", err)
		}
		person, err = get(ctx, q, viewer, id)
		return err
	})
	if err != nil {
		return Person{}, err
	}
	return person, nil
}

// DeletePerson only hides the person; their relationships stay, so RestorePerson puts them back where they were (§3.1).
// It's refused while an enabled login is linked to them; a disabled one loses the link (§5.1).
func (s *Service) DeletePerson(ctx context.Context, id uuid.UUID) error {
	return s.write(ctx, "delete person", func(q *gen.Queries) error {
		found, err := q.LockPersonToDelete(ctx, id)
		if err != nil {
			return fmt.Errorf("lock person: %w", err)
		}
		if !found {
			return ErrPersonNotFound
		}
		login, err := q.LockPersonLogin(ctx, &id)
		switch {
		case errors.Is(err, pgx.ErrNoRows):
		case err != nil:
			return fmt.Errorf("lock login: %w", err)
		case login.Enabled:
			return ErrPersonHasLogin
		default:
			// A disabled login loses the link, so no login ever points at someone deleted (§5.1).
			if err := q.SetUserPerson(ctx, gen.SetUserPersonParams{ID: login.ID}); err != nil {
				return fmt.Errorf("unlink login: %w", err)
			}
		}
		if err := q.SoftDeletePerson(ctx, id); err != nil {
			return fmt.Errorf("delete person: %w", err)
		}
		return nil
	})
}

func (s *Service) RestorePerson(ctx context.Context, id uuid.UUID) (Person, error) {
	var person Person
	err := s.write(ctx, "restore person", func(q *gen.Queries) error {
		n, err := q.RestorePerson(ctx, id)
		if err != nil {
			return fmt.Errorf("restore person: %w", err)
		}
		if n == 0 {
			return ErrPersonNotFound
		}
		person, err = get(ctx, q, Viewer{IsAdmin: true}, id)
		return err
	})
	if err != nil {
		return Person{}, err
	}
	return person, nil
}

func (p PersonPatch) apply(in PersonInput) PersonInput {
	set(&in.FirstName, p.FirstName)
	set(&in.MiddleName, p.MiddleName)
	set(&in.LastName, p.LastName)
	set(&in.Nickname, p.Nickname)
	set(&in.MaidenName, p.MaidenName)
	set(&in.Side, p.Side)
	set(&in.BirthPlace, p.BirthPlace)
	set(&in.Gender, p.Gender)
	set(&in.BirthDate, p.BirthDate)
	set(&in.BirthDatePrecision, p.BirthDatePrecision)
	set(&in.DeathDate, p.DeathDate)
	set(&in.DeathDatePrecision, p.DeathDatePrecision)
	set(&in.IsDeceased, p.IsDeceased)
	set(&in.Bio, p.Bio)
	return in
}

func set[T any](dst *T, o Opt[T]) {
	if o.Set {
		*dst = o.Value
	}
}

type fields struct {
	PersonInput
	birthDate, deathDate *time.Time
}

func normalize(in PersonInput) (fields, error) {
	f := fields{PersonInput: in}
	f.FirstName = strings.TrimSpace(in.FirstName)
	if f.FirstName == "" {
		return fields{}, fmt.Errorf("%w: a first name is required", ErrInvalidPerson)
	}
	for _, field := range []struct {
		name      string
		value     **string
		max       int
		multiline bool
		isName    bool
	}{
		{"middle name", &f.MiddleName, maxNameLength, false, true},
		{"last name", &f.LastName, maxNameLength, false, true},
		{"nickname", &f.Nickname, maxNameLength, false, true},
		{"maiden name", &f.MaidenName, maxNameLength, false, true},
		{"birth place", &f.BirthPlace, maxPlaceLength, false, false},
		{"bio", &f.Bio, maxBioLength, true, false},
	} {
		*field.value = trimmed(*field.value)
		if *field.value == nil {
			continue
		}
		if !storable(**field.value) || (!field.multiline && hasControl(**field.value)) {
			return fields{}, fmt.Errorf("%w: the %s contains a character that isn't allowed", ErrInvalidPerson, field.name)
		}
		if utf8.RuneCountInString(**field.value) > field.max {
			return fields{}, fmt.Errorf("%w: the %s is longer than %d characters", ErrInvalidPerson, field.name, field.max)
		}
		if field.isName {
			**field.value = names.CapitalizeLowercase(**field.value)
		}
	}
	if !storable(f.FirstName) || hasControl(f.FirstName) {
		return fields{}, fmt.Errorf("%w: the first name contains a character that isn't allowed", ErrInvalidPerson)
	}
	if utf8.RuneCountInString(f.FirstName) > maxNameLength {
		return fields{}, fmt.Errorf("%w: the first name is longer than %d characters", ErrInvalidPerson, maxNameLength)
	}
	f.FirstName = names.CapitalizeLowercase(f.FirstName)
	if f.Side != nil && !slices.Contains(sides, *f.Side) {
		return fields{}, fmt.Errorf("%w: side must be one of %s", ErrInvalidPerson, strings.Join(sides, ", "))
	}
	if f.Gender != nil && !slices.Contains(genders, *f.Gender) {
		return fields{}, fmt.Errorf("%w: gender must be one of %s", ErrInvalidPerson, strings.Join(genders, ", "))
	}
	var err error
	// A birthday gets a day of grace: a member enters their own, and it's already tomorrow in Asia.
	if f.birthDate, err = parseDate("birth", f.BirthDate, f.BirthDatePrecision, 1); err != nil {
		return fields{}, err
	}
	if f.deathDate, err = parseDate("death", f.DeathDate, f.DeathDatePrecision, 0); err != nil {
		return fields{}, err
	}
	if f.deathDate != nil && !f.IsDeceased {
		return fields{}, fmt.Errorf("%w: a death date needs is_deceased", ErrInvalidPerson)
	}
	if f.birthDate != nil && f.deathDate != nil && lastDay(*f.deathDate, *f.DeathDatePrecision).Before(*f.birthDate) {
		return fields{}, fmt.Errorf("%w: the death date is before the birth date", ErrInvalidPerson)
	}
	return f, nil
}

// lastDay is the latest day a date can mean: a month or year is stored as its first day.
func lastDay(date time.Time, precision string) time.Time {
	switch precision {
	case "month":
		return date.AddDate(0, 1, -1)
	case "year", "circa":
		return date.AddDate(1, 0, -1)
	}
	return date
}

func parseDate(what string, value, precision *string, graceDays int) (*time.Time, error) {
	if (value == nil) != (precision == nil) {
		return nil, fmt.Errorf("%w: give the %s date and its precision together", ErrInvalidPerson, what)
	}
	if value == nil {
		return nil, nil
	}
	layout, ok := dateLayout[*precision]
	if !ok {
		return nil, fmt.Errorf("%w: the %s date precision must be day, month, year or circa", ErrInvalidPerson, what)
	}
	date, err := time.Parse(layout, *value)
	if err != nil || len(*value) != len(layout) {
		return nil, fmt.Errorf("%w: the %s date must look like %s for precision %s", ErrInvalidPerson, what, layout, *precision)
	}
	if date.After(time.Now().AddDate(0, 0, graceDays)) {
		return nil, fmt.Errorf("%w: the %s date is in the future", ErrInvalidPerson, what)
	}
	return &date, nil
}

func fromRow(row gen.LockPersonRow) PersonInput {
	return PersonInput{
		FirstName: row.FirstName, MiddleName: row.MiddleName, LastName: row.LastName, Nickname: row.Nickname, MaidenName: row.MaidenName,
		Side: row.Side, BirthPlace: row.BirthPlace, Gender: row.Gender,
		BirthDate: formatDate(row.BirthDate, row.BirthDatePrecision), BirthDatePrecision: row.BirthDatePrecision,
		DeathDate: formatDate(row.DeathDate, row.DeathDatePrecision), DeathDatePrecision: row.DeathDatePrecision,
		IsDeceased: row.IsDeceased, Bio: row.Bio,
	}
}

func toPerson(row gen.GetPersonRow) Person {
	p := Person{
		ID: row.ID, FirstName: row.FirstName, MiddleName: row.MiddleName, LastName: row.LastName, Nickname: row.Nickname,
		MaidenName: row.MaidenName, Side: row.Side, BirthPlace: row.BirthPlace, Gender: row.Gender, IsDeceased: row.IsDeceased, Bio: row.Bio,
		DeathDate: formatDate(row.DeathDate, row.DeathDatePrecision), DeathDatePrecision: row.DeathDatePrecision,
		AvatarMediaID: row.AvatarMediaID,
	}
	// The precision only goes out with a date the viewer may see.
	if row.BirthDate != "" {
		p.BirthDate, p.BirthDatePrecision = &row.BirthDate, row.BirthDatePrecision
	}
	return p
}

func formatDate(date *time.Time, precision *string) *string {
	if date == nil || precision == nil {
		return nil
	}
	s := date.Format(dateLayout[*precision])
	return &s
}

func trimmed(s *string) *string {
	if s == nil {
		return nil
	}
	t := strings.TrimSpace(*s)
	if t == "" {
		return nil
	}
	return &t
}

// storable is text Postgres can keep: TEXT refuses NUL and invalid UTF-8, which would otherwise surface as a 500.
func storable(s string) bool {
	return utf8.ValidString(s) && !strings.ContainsRune(s, 0)
}

// hasControl finds line breaks and other control characters, which a one-line field never needs: names go into
// email subjects, where a line break would make every invite from that person fail.
func hasControl(s string) bool {
	return strings.ContainsFunc(s, unicode.IsControl)
}

// SearchQuery is a name search as typed, trimmed; it's refused when it couldn't be one.
func SearchQuery(q string) (string, error) {
	q = strings.TrimSpace(q)
	if !storable(q) {
		return "", fmt.Errorf("%w: search contains a character that isn't allowed", ErrInvalidFilter)
	}
	if utf8.RuneCountInString(q) > maxQueryLength {
		return "", fmt.Errorf("%w: search is longer than %d characters", ErrInvalidFilter, maxQueryLength)
	}
	return q, nil
}

var likeEscaper = strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)

// EscapeLike makes s match itself literally in a LIKE pattern with ESCAPE '\'.
func EscapeLike(s string) string {
	return likeEscaper.Replace(s)
}
