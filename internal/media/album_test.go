package media

import (
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/kdelpe/family-hub/internal/database/gen"
	"github.com/kdelpe/family-hub/internal/family"
)

func TestCovers(t *testing.T) {
	svc, pool, admin := newService(t)
	newEvent := func(title string) uuid.UUID {
		var id uuid.UUID
		require.NoError(t, pool.QueryRow(t.Context(), `INSERT INTO events (title) VALUES ($1) RETURNING id`, title).Scan(&id))
		return id
	}
	add := func(event uuid.UUID, body string) uuid.UUID {
		up, err := svc.CreateUpload(t.Context(), admin, UploadInput{MimeType: "image/jpeg", SizeBytes: int64(len(body)), EventID: &event})
		require.NoError(t, err)
		cleanUp(t, svc, pool, up.MediaID)
		put(t, up.Original, []byte(body))
		_, err = svc.Confirm(t.Context(), admin, up.MediaID, ConfirmInput{})
		require.NoError(t, err)
		return up.MediaID
	}
	wedding, reunion, empty, gone := newEvent("Wedding"), newEvent("Reunion"), newEvent("Picnic"), newEvent("Party")
	rosa := insertPerson(t, pool, "Rosa", "Pierre")
	jean := insertPerson(t, pool, "Jean", "Pierre")
	removed := add(wedding, "removed")
	vows := add(wedding, "vows")
	cake := add(wedding, "cake")
	_, err := svc.Update(t.Context(), vows, Patch{PersonIDs: family.Opt[[]uuid.UUID]{Set: true, Value: []uuid.UUID{rosa, jean}}})
	require.NoError(t, err)
	_, err = svc.Update(t.Context(), cake, Patch{PersonIDs: family.Opt[[]uuid.UUID]{Set: true, Value: []uuid.UUID{rosa}}})
	require.NoError(t, err)
	add(reunion, "group")
	add(gone, "party")
	pending, err := svc.CreateUpload(t.Context(), admin, UploadInput{MimeType: "image/jpeg", SizeBytes: 5, EventID: &wedding})
	require.NoError(t, err)
	cleanUp(t, svc, pool, pending.MediaID)
	require.NoError(t, svc.Delete(t.Context(), removed))
	_, err = pool.Exec(t.Context(), `UPDATE events SET deleted_at = now() WHERE id = $1`, gone)
	require.NoError(t, err)

	covers, err := svc.Covers(t.Context())

	require.NoError(t, err)
	got := map[uuid.UUID]Cover{}
	for _, c := range covers {
		got[c.EventID] = c
	}
	require.Contains(t, got, wedding)
	assert.Equal(t, int64(2), got[wedding].Photos, "only ready, kept photos count")
	assert.Zero(t, got[wedding].Videos)
	assert.Equal(t, "vows", string(download(t, got[wedding].URL)), "the cover is the album's first, with a link that works")
	assert.Equal(t, "photo", got[wedding].Kind)
	require.Len(t, got[wedding].People, 2, "each person once, though tagged twice")
	assert.Equal(t, []uuid.UUID{jean, rosa}, []uuid.UUID{got[wedding].People[0].ID, got[wedding].People[1].ID}, "in name order")
	assert.Equal(t, int64(1), got[reunion].Photos)
	assert.Empty(t, got[reunion].People)
	assert.NotContains(t, got, empty, "an event without photos has no cover")
	assert.NotContains(t, got, gone, "a deleted event's photos aren't offered")
}

func TestAlbum(t *testing.T) {
	svc, pool, admin := newService(t)
	rosa := insertPerson(t, pool, "Rosa", "Pierre")
	jean := insertPerson(t, pool, "Jean", "Pierre")
	var event, otherEvent uuid.UUID
	require.NoError(t, pool.QueryRow(t.Context(), `INSERT INTO events (title) VALUES ('Wedding') RETURNING id`).Scan(&event))
	require.NoError(t, pool.QueryRow(t.Context(), `INSERT INTO events (title) VALUES ('Reunion') RETURNING id`).Scan(&otherEvent))
	add := func(event uuid.UUID, caption string, people ...uuid.UUID) uuid.UUID {
		body := []byte("photo")
		up, err := svc.CreateUpload(t.Context(), admin, UploadInput{MimeType: "image/jpeg", SizeBytes: int64(len(body)), EventID: &event})
		require.NoError(t, err)
		cleanUp(t, svc, pool, up.MediaID)
		put(t, up.Original, body)
		_, err = svc.Confirm(t.Context(), admin, up.MediaID, ConfirmInput{Caption: &caption, PersonIDs: people})
		require.NoError(t, err)
		return up.MediaID
	}
	first := add(event, "The vows", rosa, jean)
	second := add(event, "The cake")
	deleted := add(event, "Blurry")
	add(otherEvent, "Elsewhere")
	pending, err := svc.CreateUpload(t.Context(), admin, UploadInput{MimeType: "image/jpeg", SizeBytes: 5, EventID: &event})
	require.NoError(t, err)
	require.NoError(t, svc.Delete(t.Context(), deleted))

	items, err := svc.Album(t.Context(), event)

	require.NoError(t, err)
	ids := make([]uuid.UUID, 0, len(items))
	for _, item := range items {
		ids = append(ids, item.ID)
		assert.Equal(t, "photo", string(download(t, item.URL)), "each comes with a link that works")
	}
	assert.Equal(t, []uuid.UUID{first, second}, ids, "oldest first, without deleted, pending or other events' photos")
	assert.NotContains(t, ids, pending.MediaID)
	require.Len(t, items, 2)
	assert.Equal(t, []uuid.UUID{jean, rosa}, []uuid.UUID{items[0].People[0].ID, items[0].People[1].ID}, "tags in name order")
	assert.Empty(t, items[1].People)

	t.Run("a deleted event has no album", func(t *testing.T) {
		_, err := pool.Exec(t.Context(), `UPDATE events SET deleted_at = now() WHERE id = $1`, otherEvent)
		require.NoError(t, err)
		_, err = svc.Album(t.Context(), otherEvent)
		assert.ErrorIs(t, err, ErrEventNotFound)
	})
}

func TestUpdateAndDeleteMedia(t *testing.T) {
	svc, pool, admin := newService(t)
	rosa := insertPerson(t, pool, "Rosa", "Pierre")
	jean := insertPerson(t, pool, "Jean", "Pierre")
	var event uuid.UUID
	require.NoError(t, pool.QueryRow(t.Context(), `INSERT INTO events (title) VALUES ('Wedding') RETURNING id`).Scan(&event))
	body := []byte("photo")
	up, err := svc.CreateUpload(t.Context(), admin, UploadInput{MimeType: "image/jpeg", SizeBytes: int64(len(body)), EventID: &event})
	require.NoError(t, err)
	cleanUp(t, svc, pool, up.MediaID)
	put(t, up.Original, body)
	_, err = svc.Confirm(t.Context(), admin, up.MediaID, ConfirmInput{Caption: new("The vows"), PersonIDs: []uuid.UUID{rosa}})
	require.NoError(t, err)
	gone := insertPerson(t, pool, "Gone", "Pierre")
	_, err = pool.Exec(t.Context(), `UPDATE persons SET deleted_at = now() WHERE id = $1`, gone)
	require.NoError(t, err)

	tests := []struct {
		name        string
		patch       Patch
		wantErr     error
		wantCaption *string
		wantPeople  []uuid.UUID
	}{
		{name: "only the caption changes", patch: Patch{Caption: family.Opt[*string]{Set: true, Value: new("  The first dance ")}},
			wantCaption: new("The first dance"), wantPeople: []uuid.UUID{rosa}},
		{name: "the people are replaced", patch: Patch{PersonIDs: family.Opt[[]uuid.UUID]{Set: true, Value: []uuid.UUID{jean}}},
			wantCaption: new("The first dance"), wantPeople: []uuid.UUID{jean}},
		{name: "both cleared", patch: Patch{Caption: family.Opt[*string]{Set: true}, PersonIDs: family.Opt[[]uuid.UUID]{Set: true}},
			wantPeople: []uuid.UUID{}},
		{name: "someone not in the tree is refused", patch: Patch{PersonIDs: family.Opt[[]uuid.UUID]{Set: true, Value: []uuid.UUID{gone}}},
			wantErr: ErrInvalid},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := svc.Update(t.Context(), up.MediaID, tt.patch)

			if tt.wantErr != nil {
				assert.ErrorIs(t, err, tt.wantErr)
				return
			}
			require.NoError(t, err)
			assert.Equal(t, tt.wantCaption, got.Caption)
			people := []uuid.UUID{}
			for _, p := range got.People {
				people = append(people, p.ID)
			}
			assert.Equal(t, tt.wantPeople, people)
		})
	}

	t.Run("a deleted person's tag survives an edit and returns with them", func(t *testing.T) {
		_, err := svc.Update(t.Context(), up.MediaID, Patch{PersonIDs: family.Opt[[]uuid.UUID]{Set: true, Value: []uuid.UUID{rosa, jean}}})
		require.NoError(t, err)
		_, err = pool.Exec(t.Context(), `UPDATE persons SET deleted_at = now() WHERE id = $1`, jean)
		require.NoError(t, err)

		_, err = svc.Update(t.Context(), up.MediaID, Patch{PersonIDs: family.Opt[[]uuid.UUID]{Set: true, Value: []uuid.UUID{rosa}}})
		require.NoError(t, err)
		_, err = pool.Exec(t.Context(), `UPDATE persons SET deleted_at = NULL WHERE id = $1`, jean)
		require.NoError(t, err)

		got, err := svc.Get(t.Context(), up.MediaID)
		require.NoError(t, err)
		assert.ElementsMatch(t, []uuid.UUID{rosa, jean}, []uuid.UUID{got.People[0].ID, got.People[1].ID})
	})

	t.Run("tagging someone already tagged keeps the one tag", func(t *testing.T) {
		// What an edit meets when a person is restored between clearing the tags and adding them again.
		require.NoError(t, tag(t.Context(), gen.New(pool), up.MediaID, []uuid.UUID{rosa}))

		got, err := svc.Get(t.Context(), up.MediaID)
		require.NoError(t, err)
		assert.Len(t, got.People, 2)
	})

	t.Run("a profile picture can't be changed or deleted here", func(t *testing.T) {
		avatar := setAvatar(t, svc, pool, family.Viewer{UserID: admin, IsAdmin: true}, rosa)

		_, err := svc.Update(t.Context(), avatar, Patch{Caption: family.Opt[*string]{Set: true, Value: new("x")}})
		assert.ErrorIs(t, err, ErrNotFound)
		_, err = svc.Update(t.Context(), avatar, Patch{Caption: family.Opt[*string]{Set: true, Value: new(strings.Repeat("x", maxCaptionLength+1))}})
		assert.ErrorIs(t, err, ErrNotFound, "not found, whatever was sent")
		assert.ErrorIs(t, svc.Delete(t.Context(), avatar), ErrNotFound)
		assert.Equal(t, &avatar, avatarOf(t, pool, rosa), "still her picture")
	})

	t.Run("a deleted photo is gone", func(t *testing.T) {
		require.NoError(t, svc.Delete(t.Context(), up.MediaID))

		assert.ErrorIs(t, svc.Delete(t.Context(), up.MediaID), ErrNotFound)
		_, err := svc.Get(t.Context(), up.MediaID)
		assert.ErrorIs(t, err, ErrNotFound)
	})
}
