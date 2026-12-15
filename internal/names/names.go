// Package names tidies the names people type in before they're saved.
package names

import "unicode"

// CapitalizeLowercase capitalizes each word of a name typed all in lowercase ("jean-louis" → "Jean-Louis");
// a name with any capital, like "de la Cruz", is kept as typed.
func CapitalizeLowercase(s string) string {
	for _, r := range s {
		if unicode.IsUpper(r) || unicode.IsTitle(r) {
			return s
		}
	}
	out := []rune(s)
	inWord := false
	for i, r := range out {
		switch {
		case unicode.IsLetter(r) || unicode.IsDigit(r):
			if !inWord {
				out[i] = unicode.ToTitle(r)
			}
			inWord = true
		case unicode.Is(unicode.M, r):
		default:
			inWord = false
		}
	}
	return string(out)
}
