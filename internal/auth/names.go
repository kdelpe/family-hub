package auth

import "github.com/kdelpe/family-hub/internal/mail"

func FullName(first string, last *string) string {
	if last == nil {
		return first
	}
	return first + " " + *last
}

// DisplayName is how the app writes a name in a line of text: Jean-Robert Pluviose “Ti Bob”.
func DisplayName(first string, last, nickname *string) string {
	name := mail.OneLine(FullName(first, last))
	if nickname != nil {
		if n := mail.OneLine(*nickname); n != "" {
			name += " “" + n + "”"
		}
	}
	return name
}
