package media

import (
	"slices"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/kdelpe/family-hub/internal/family"
)

func TestSetAndReplaceAvatar(t *testing.T) {
	svc, pool, admin := newService(t)
	rosa := insertPerson(t, pool, "Rosa", "Pierre")
	var member uuid.UUID
	require.NoError(t, pool.QueryRow(t.Context(), `INSERT INTO users (email, role, person_id) VALUES ('rosa@example.com', 'member', $1) RETURNING id`, rosa).Scan(&member))
	self := family.Viewer{UserID: member, PersonID: &rosa}

	first := setAvatar(t, svc, pool, self, rosa)
	assert.Equal(t, &first, avatarOf(t, pool, rosa))
	tree, err := family.NewService(pool).Tree(t.Context())
	require.NoError(t, err)
	inTree := slices.IndexFunc(tree.Persons, func(p family.TreePerson) bool { return p.ID == rosa })
	require.NotEqual(t, -1, inTree)
	assert.Equal(t, &first, tree.Persons[inTree].AvatarMediaID, "the tree, Members book, Home and Stories read the same column")

	// An admin may change anyone's; the one replaced is soft-deleted, so it no longer shows.
	second := setAvatar(t, svc, pool, family.Viewer{UserID: admin, IsAdmin: true}, rosa)
	assert.Equal(t, &second, avatarOf(t, pool, rosa))
	_, err = svc.Get(t.Context(), first)
	require.ErrorIs(t, err, ErrNotFound)

	// Deleting the person hides their picture; restoring them brings it back.
	_, err = pool.Exec(t.Context(), `UPDATE persons SET deleted_at = now() WHERE id = $1`, rosa)
	require.NoError(t, err)
	_, err = svc.Get(t.Context(), second)
	require.ErrorIs(t, err, ErrNotFound)
	_, err = pool.Exec(t.Context(), `UPDATE persons SET deleted_at = NULL WHERE id = $1`, rosa)
	require.NoError(t, err)
	_, err = svc.Get(t.Context(), second)
	require.NoError(t, err)

	require.NoError(t, svc.RemoveAvatar(t.Context(), self, rosa))
	assert.Nil(t, avatarOf(t, pool, rosa))
	_, err = svc.Get(t.Context(), second)
	require.ErrorIs(t, err, ErrNotFound)
}

func TestOnlyAdminsChangeSomeoneElsesAvatar(t *testing.T) {
	svc, pool, _ := newService(t)
	rosa, ana := insertPerson(t, pool, "Rosa", "Pierre"), insertPerson(t, pool, "Ana", "Pluviose")
	var member uuid.UUID
	require.NoError(t, pool.QueryRow(t.Context(), `INSERT INTO users (email, role, person_id) VALUES ('rosa@example.com', 'member', $1) RETURNING id`, rosa).Scan(&member))
	rosaViewer := family.Viewer{UserID: member, PersonID: &rosa}
	unlinked := family.Viewer{UserID: member}

	tests := []struct {
		name   string
		viewer family.Viewer
	}{
		{"someone else's", rosaViewer},
		{"a login not linked to anyone", unlinked},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			_, err := svc.CreateAvatarUpload(t.Context(), tt.viewer, ana, AvatarInput{MimeType: "image/jpeg", SizeBytes: 5})
			require.ErrorIs(t, err, ErrForbidden)
			require.ErrorIs(t, svc.SetAvatar(t.Context(), tt.viewer, ana, uuid.New(), nil, nil), ErrForbidden)
			require.ErrorIs(t, svc.RemoveAvatar(t.Context(), tt.viewer, ana), ErrForbidden)
		})
	}
}

func TestSetAvatarNeedsTheUploadAndThePerson(t *testing.T) {
	svc, pool, admin := newService(t)
	adminViewer := family.Viewer{UserID: admin, IsAdmin: true}
	gone := insertPerson(t, pool, "Gone", "Pierre")
	_, err := pool.Exec(t.Context(), `UPDATE persons SET deleted_at = now() WHERE id = $1`, gone)
	require.NoError(t, err)
	rosa := insertPerson(t, pool, "Rosa", "Pierre")
	_, err = svc.CreateAvatarUpload(t.Context(), adminViewer, gone, AvatarInput{MimeType: "image/jpeg", SizeBytes: 5})
	require.ErrorIs(t, err, family.ErrPersonNotFound)

	up, err := svc.CreateAvatarUpload(t.Context(), adminViewer, rosa, AvatarInput{MimeType: "image/jpeg", SizeBytes: 5})
	require.NoError(t, err)
	cleanUp(t, svc, pool, up.MediaID)
	require.ErrorIs(t, svc.SetAvatar(t.Context(), adminViewer, rosa, up.MediaID, nil, nil), ErrNotUploaded)

	put(t, up.Original, []byte("photo"))
	require.ErrorIs(t, svc.SetAvatar(t.Context(), adminViewer, gone, up.MediaID, nil, nil), family.ErrPersonNotFound)
	_, err = svc.Get(t.Context(), up.MediaID)
	require.ErrorIs(t, err, ErrNotFound, "nothing was confirmed")
}

func setAvatar(t *testing.T, svc *Service, pool *pgxpool.Pool, viewer family.Viewer, personID uuid.UUID) uuid.UUID {
	t.Helper()
	body := []byte("a square crop")
	up, err := svc.CreateAvatarUpload(t.Context(), viewer, personID, AvatarInput{MimeType: "image/jpeg", SizeBytes: int64(len(body))})
	require.NoError(t, err)
	assert.Nil(t, up.Display, "a picture is one object")
	cleanUp(t, svc, pool, up.MediaID)
	put(t, up.Original, body)
	require.NoError(t, svc.SetAvatar(t.Context(), viewer, personID, up.MediaID, new(int32(512)), new(int32(512))))
	return up.MediaID
}

func avatarOf(t *testing.T, pool *pgxpool.Pool, personID uuid.UUID) *uuid.UUID {
	t.Helper()
	got, err := family.NewService(pool).GetPerson(t.Context(), family.Viewer{IsAdmin: true}, personID)
	require.NoError(t, err)
	return got.AvatarMediaID
}

func TestAvatarRefusals(t *testing.T) {
	svc, pool, admin := newService(t)
	adminViewer := family.Viewer{UserID: admin, IsAdmin: true}
	rosa := insertPerson(t, pool, "Rosa", "Pierre")

	// Under the test service's upload cap, so the general upload can sign more than a picture may hold.
	svc.maxAvatar = 100
	_, err := svc.CreateAvatarUpload(t.Context(), adminViewer, rosa, AvatarInput{MimeType: "image/jpeg", SizeBytes: 101})
	require.ErrorIs(t, err, ErrInvalid)

	var event uuid.UUID
	require.NoError(t, pool.QueryRow(t.Context(), `INSERT INTO events (title) VALUES ('Wedding') RETURNING id`).Scan(&event))
	body := []byte("album photo")
	up, err := svc.CreateUpload(t.Context(), admin, UploadInput{MimeType: "image/jpeg", SizeBytes: int64(len(body)), EventID: &event})
	require.NoError(t, err)
	cleanUp(t, svc, pool, up.MediaID)
	put(t, up.Original, body)
	err = svc.SetAvatar(t.Context(), adminViewer, rosa, up.MediaID, nil, nil)
	require.ErrorIs(t, err, ErrInvalid)
	assert.ErrorContains(t, err, "belongs to an event")
	assert.Nil(t, avatarOf(t, pool, rosa))
	_, err = svc.Get(t.Context(), up.MediaID)
	require.ErrorIs(t, err, ErrNotFound, "still pending, so its own confirm can take it")

	// A photo signed through the general upload must keep to the picture's cap too.
	big, err := svc.CreateUpload(t.Context(), admin, UploadInput{MimeType: "image/jpeg", SizeBytes: 101})
	require.NoError(t, err)
	cleanUp(t, svc, pool, big.MediaID)
	put(t, big.Original, make([]byte, 101))
	err = svc.SetAvatar(t.Context(), adminViewer, rosa, big.MediaID, nil, nil)
	require.ErrorIs(t, err, ErrInvalid)
	assert.ErrorContains(t, err, "at most 100 bytes")
	assert.Nil(t, avatarOf(t, pool, rosa))

	withCopy, err := svc.CreateUpload(t.Context(), admin, UploadInput{MimeType: "image/jpeg", SizeBytes: 5, DisplaySizeBytes: new(int64(500))})
	require.NoError(t, err)
	cleanUp(t, svc, pool, withCopy.MediaID)
	put(t, withCopy.Original, []byte("small"))
	put(t, *withCopy.Display, make([]byte, 500))
	err = svc.SetAvatar(t.Context(), adminViewer, rosa, withCopy.MediaID, nil, nil)
	require.ErrorIs(t, err, ErrInvalid)
	assert.ErrorContains(t, err, "no display copy")
	assert.Nil(t, avatarOf(t, pool, rosa))
}
