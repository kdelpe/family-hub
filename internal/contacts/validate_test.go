package contacts

import (
	"os"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/kdelpe/family-hub/internal/database"
	"github.com/kdelpe/family-hub/internal/testdb"
)

func TestNormalize(t *testing.T) {
	tests := []struct {
		name    string
		in      Contact
		want    *Contact
		wantErr string
	}{
		{name: "an email", in: Contact{Kind: "email", Value: " maya@example.com ", Visibility: "family", Label: new(" Personal ")},
			want: &Contact{Kind: "email", Value: "maya@example.com", Visibility: "family", Label: new("Personal")}},
		{name: "a blank label is none", in: Contact{Kind: "other", Value: "Ask at church", Visibility: "hidden", Label: new("  ")},
			want: &Contact{Kind: "other", Value: "Ask at church", Visibility: "hidden"}},
		{name: "a phone", in: Contact{Kind: "phone", Value: "+1 (555) 010-0000", Visibility: "on_request"},
			want: &Contact{Kind: "phone", Value: "+1 (555) 010-0000", Visibility: "on_request"}},
		{name: "an address over lines", in: Contact{Kind: "address", Value: "12 Rue Pavée\r\nJacmel", Visibility: "hidden"},
			want: &Contact{Kind: "address", Value: "12 Rue Pavée\nJacmel", Visibility: "hidden"}},
		{name: "a WhatsApp number", in: Contact{Kind: "social", Platform: new("whatsapp"), Value: "+509 3400 0000", Visibility: "on_request"},
			want: &Contact{Kind: "social", Platform: new("whatsapp"), Value: "+509 3400 0000", Visibility: "on_request"}},
		{name: "a handle", in: Contact{Kind: "social", Platform: new("instagram"), Value: "@maya.p", Visibility: "family"},
			want: &Contact{Kind: "social", Platform: new("instagram"), Value: "@maya.p", Visibility: "family"}},
		{name: "a link on the platform", in: Contact{Kind: "social", Platform: new("x"), Value: "https://www.twitter.com/maya", Visibility: "family"},
			want: &Contact{Kind: "social", Platform: new("x"), Value: "https://www.twitter.com/maya", Visibility: "family"}},
		{name: "anything for another platform", in: Contact{Kind: "social", Platform: new("other"), Value: "maya on Signal", Visibility: "hidden"},
			want: &Contact{Kind: "social", Platform: new("other"), Value: "maya on Signal", Visibility: "hidden"}},

		{name: "an unknown kind", in: Contact{Kind: "fax", Value: "1", Visibility: "hidden"}, wantErr: "kind must be"},
		{name: "social without a platform", in: Contact{Kind: "social", Value: "maya", Visibility: "hidden"}, wantErr: "a platform goes with kind social"},
		{name: "a platform on an email", in: Contact{Kind: "email", Platform: new("x"), Value: "maya@example.com", Visibility: "hidden"}, wantErr: "a platform goes with kind social"},
		{name: "an unknown platform", in: Contact{Kind: "social", Platform: new("myspace"), Value: "maya", Visibility: "hidden"}, wantErr: "platform must be"},
		{name: "a phone listed for the family", in: Contact{Kind: "phone", Value: "+1 555 010 0000", Visibility: "family"},
			wantErr: "visibility must be hidden or on_request"},
		{name: "WhatsApp listed for the family", in: Contact{Kind: "social", Platform: new("whatsapp"), Value: "+1 555 010 0000", Visibility: "family"},
			wantErr: "visibility must be hidden or on_request"},
		{name: "an address on request", in: Contact{Kind: "address", Value: "Jacmel", Visibility: "on_request"}, wantErr: "visibility must be hidden for this kind"},
		{name: "an address listed for the family", in: Contact{Kind: "address", Value: "Jacmel", Visibility: "family"}, wantErr: "visibility must be hidden for this kind"},
		{name: "an email on request", in: Contact{Kind: "email", Value: "maya@example.com", Visibility: "on_request"}, wantErr: "visibility must be hidden or family"},
		{name: "a blank value", in: Contact{Kind: "other", Value: "  ", Visibility: "hidden"}, wantErr: "can't be blank"},
		{name: "a line break outside an address", in: Contact{Kind: "other", Value: "a\nb", Visibility: "hidden"}, wantErr: "isn't allowed"},
		{name: "a NUL in an address", in: Contact{Kind: "address", Value: "a\x00b", Visibility: "hidden"}, wantErr: "isn't allowed"},
		{name: "a value too long", in: Contact{Kind: "other", Value: strings.Repeat("a", maxValueLength+1), Visibility: "hidden"}, wantErr: "longer than 200"},
		{name: "an email as long as a sign-in may be", in: Contact{Kind: "email", Value: emailOf(254), Visibility: "hidden"},
			want: &Contact{Kind: "email", Value: emailOf(254), Visibility: "hidden"}},
		{name: "an email too long", in: Contact{Kind: "email", Value: emailOf(255), Visibility: "hidden"}, wantErr: "longer than 254"},
		{name: "a label over two lines", in: Contact{Kind: "other", Value: "a", Label: new("a\nb"), Visibility: "hidden"}, wantErr: "the label must be one line"},
		{name: "an email with a name", in: Contact{Kind: "email", Value: "Maya <maya@example.com>", Visibility: "hidden"}, wantErr: "an email address"},
		{name: "a phone with letters", in: Contact{Kind: "phone", Value: "call me", Visibility: "hidden"}, wantErr: "a phone number"},
		{name: "a phone too short", in: Contact{Kind: "phone", Value: "1234", Visibility: "hidden"}, wantErr: "a phone number"},
		{name: "a link elsewhere", in: Contact{Kind: "social", Platform: new("instagram"), Value: "https://evil.example.com/maya", Visibility: "family"},
			wantErr: "a handle or an https link"},
		{name: "a lookalike host", in: Contact{Kind: "social", Platform: new("instagram"), Value: "https://notinstagram.com/maya", Visibility: "family"},
			wantErr: "a handle or an https link"},
		{name: "a plain-http link", in: Contact{Kind: "social", Platform: new("instagram"), Value: "http://instagram.com/maya", Visibility: "family"},
			wantErr: "a handle or an https link"},
		{name: "a javascript link", in: Contact{Kind: "social", Platform: new("youtube"), Value: "javascript:alert(1)", Visibility: "family"},
			wantErr: "a handle or an https link"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := tt.in
			err := got.normalize(true)

			if tt.wantErr != "" {
				require.ErrorIs(t, err, ErrInvalidContact)
				assert.Contains(t, err.Error(), tt.wantErr)
				return
			}
			require.NoError(t, err)
			assert.Equal(t, *tt.want, got)
		})
	}
}

func TestTheSeedsContactsAreValid(t *testing.T) {
	pool := testdb.MigratedPool(t, database.MigrateUp)
	seed, err := os.ReadFile("../database/seed.sql")
	require.NoError(t, err)
	_, err = pool.Exec(t.Context(), string(seed))
	require.NoError(t, err)
	rows, err := pool.Query(t.Context(), `SELECT kind, platform, label, value, visibility FROM contact_methods`)
	require.NoError(t, err)
	contacts, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (Contact, error) {
		var c Contact
		return c, r.Scan(&c.Kind, &c.Platform, &c.Label, &c.Value, &c.Visibility)
	})
	require.NoError(t, err)
	require.NotEmpty(t, contacts)

	for _, c := range contacts {
		t.Run(c.Value, func(t *testing.T) {
			assert.NoError(t, c.normalize(true), "editable through the API as seeded")
		})
	}
}

// emailOf builds an address n characters long (n ≥ 206) out of a full 64-character local part and 63-character labels.
func emailOf(n int) string {
	label := func(c string, size int) string { return strings.Repeat(c, size) }
	return label("a", 64) + "@" + label("b", 63) + "." + label("c", 63) + "." + label("d", n-205) + ".example.com"
}
