package names

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestCapitalizeLowercase(t *testing.T) {
	tests := []struct {
		name string
		in   string
		want string
	}{
		{name: "one word", in: "marie", want: "Marie"},
		{name: "two words", in: "marie rose", want: "Marie Rose"},
		{name: "a hyphen", in: "jean-louis", want: "Jean-Louis"},
		{name: "an apostrophe", in: "o'neil", want: "O'Neil"},
		{name: "accents", in: "émile", want: "Émile"},
		{name: "a nickname with an initial", in: "ti k", want: "Ti K"},
		{name: "Greek", in: "ζωτος", want: "Ζωτος"},
		{name: "an accent typed as a separate mark stays with its letter", in: "e\u0301mile", want: "E\u0301mile"},
		{name: "a two-letter character, as Postgres's upper case", in: "ǆemal", want: "Ǆemal"},
		{name: "a digit starts a word", in: "3rd", want: "3rd"},
		{name: "a capital anywhere keeps it as typed", in: "McDonald", want: "McDonald"},
		{name: "a particle with a capital name keeps it", in: "de la Cruz", want: "de la Cruz"},
		{name: "already capitalized", in: "Marie", want: "Marie"},
		{name: "all capitals stay", in: "PLUVIOSE", want: "PLUVIOSE"},
		{name: "empty", in: "", want: ""},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			assert.Equal(t, tt.want, CapitalizeLowercase(tt.in))
		})
	}
}
