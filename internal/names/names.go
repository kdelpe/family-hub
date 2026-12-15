// Package names tidies the names people type in before they're saved.
package names

import (
	"unicode"

	"golang.org/x/text/cases"
	"golang.org/x/text/language"
)

// CapitalizeLowercase capitalizes each word of a name typed all in lowercase ("jean-louis" → "Jean-Louis");
// a name with any capital, like "de la Cruz", is kept as typed.
func CapitalizeLowercase(s string) string {
	if cases.Lower(language.Und).String(s) != s {
		return s
	}
	out := []rune(s)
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
