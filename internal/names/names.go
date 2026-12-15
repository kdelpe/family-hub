// Package names tidies the names people type in before they're saved.
package names

import (
	"unicode"

	"golang.org/x/text/cases"
	"golang.org/x/text/language"
	"golang.org/x/text/unicode/norm"
)

// CapitalizeLowercase gives a name typed all in lowercase a capital at the start of each word, as migration 000017
// did with initcap(normalize(name, NFC)) for the names saved before: "jean-louis" is "Jean-Louis". A name with any
// capital is kept as typed, so "McDonald" and "de la Cruz" stay.
func CapitalizeLowercase(s string) string {
	if cases.Lower(language.Und).String(s) != s {
		return s
	}
	out := []rune(norm.NFC.String(s))
	inWord := false
	for i, r := range out {
		switch {
		case unicode.IsLetter(r) || unicode.IsDigit(r):
			if !inWord {
				out[i] = unicode.ToUpper(r)
			}
			inWord = true
		case unicode.Is(unicode.M, r):
		default:
			inWord = false
		}
	}
	return string(out)
}
