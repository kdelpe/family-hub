package handler

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/google/uuid"

	"github.com/kdelpe/family-hub/internal/auth"
	"github.com/kdelpe/family-hub/internal/family"
	"github.com/kdelpe/family-hub/internal/httpx"
	"github.com/kdelpe/family-hub/internal/media"
)

type MediaService interface {
	CreateUpload(ctx context.Context, uploaderID uuid.UUID, in media.UploadInput) (media.Upload, error)
	Confirm(ctx context.Context, uploaderID, id uuid.UUID, in media.ConfirmInput) (media.Media, error)
	Get(ctx context.Context, id uuid.UUID) (media.Media, error)
	URL(ctx context.Context, id uuid.UUID, variant string) (string, error)
	CreateAvatarUpload(ctx context.Context, viewer family.Viewer, personID uuid.UUID, in media.AvatarInput) (media.Upload, error)
	SetAvatar(ctx context.Context, viewer family.Viewer, personID, mediaID uuid.UUID, width, height *int32) error
	RemoveAvatar(ctx context.Context, viewer family.Viewer, personID uuid.UUID) error
	Album(ctx context.Context, eventID uuid.UUID) ([]media.AlbumItem, error)
	Covers(ctx context.Context) ([]media.Cover, error)
	Update(ctx context.Context, id uuid.UUID, patch media.Patch) (media.Media, error)
	Delete(ctx context.Context, id uuid.UUID) error
}

// Media serves photo uploads and views (architecture §9).
type Media struct {
	svc MediaService
}

func NewMedia(svc MediaService) *Media {
	return &Media{svc: svc}
}

type uploadURLRequest struct {
	Filename         string     `json:"filename"`
	MimeType         string     `json:"mime_type"`
	SizeBytes        int64      `json:"size_bytes"`
	DisplaySizeBytes *int64     `json:"display_size_bytes"`
	EventID          *uuid.UUID `json:"event_id"`
}

type uploadURLResponse struct {
	MediaID        uuid.UUID         `json:"media_id"`
	URL            string            `json:"url"`
	Headers        map[string]string `json:"headers"`
	DisplayURL     *string           `json:"display_url,omitempty"`
	DisplayHeaders map[string]string `json:"display_headers,omitempty"`
}

type confirmMediaRequest struct {
	Caption   *string     `json:"caption"`
	PersonIDs []uuid.UUID `json:"person_ids"`
	Width     *int32      `json:"width"`
	Height    *int32      `json:"height"`
}

type mediaResponse struct {
	ID         uuid.UUID             `json:"id"`
	EventID    *uuid.UUID            `json:"event_id"`
	Kind       string                `json:"kind"`
	MimeType   string                `json:"mime_type"`
	SizeBytes  int64                 `json:"size_bytes"`
	Caption    *string               `json:"caption"`
	Width      *int32                `json:"width"`
	Height     *int32                `json:"height"`
	HasDisplay bool                  `json:"has_display"`
	People     []eventPersonResponse `json:"people"`
	CreatedAt  time.Time             `json:"created_at"`
}

type albumItemResponse struct {
	mediaResponse
	URL string `json:"url"`
}

type albumResponse struct {
	Media []albumItemResponse `json:"media"`
}

type coverResponse struct {
	EventID uuid.UUID             `json:"event_id"`
	Kind    string                `json:"kind"`
	URL     string                `json:"url"`
	Photos  int64                 `json:"photos"`
	Videos  int64                 `json:"videos"`
	People  []eventPersonResponse `json:"people"`
}

type coversResponse struct {
	Covers []coverResponse `json:"covers"`
}

type updateMediaRequest struct {
	Caption   optional[*string]     `json:"caption"`
	PersonIDs optional[[]uuid.UUID] `json:"person_ids"`
}

type mediaURLResponse struct {
	URL string `json:"url"`
}

type avatarUploadRequest struct {
	MimeType  string `json:"mime_type"`
	SizeBytes int64  `json:"size_bytes"`
}

type setAvatarRequest struct {
	MediaID uuid.UUID `json:"media_id"`
	Width   *int32    `json:"width"`
	Height  *int32    `json:"height"`
}

func (m *Media) CreateUpload(w http.ResponseWriter, r *http.Request) {
	session, ok := CurrentSession(r.Context())
	if !ok {
		internalError(w, r, errors.New("no session in context"), "upload url mounted without RequireSession")
		return
	}
	var req uploadURLRequest
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	up, err := m.svc.CreateUpload(r.Context(), session.UserID, media.UploadInput(req))
	if err != nil {
		m.fail(w, r, err, "create upload")
		return
	}
	resp := uploadURLResponse{MediaID: up.MediaID, URL: up.Original.URL, Headers: up.Original.Headers}
	if up.Display != nil {
		resp.DisplayURL, resp.DisplayHeaders = &up.Display.URL, up.Display.Headers
	}
	httpx.JSON(w, http.StatusCreated, resp)
}

func (m *Media) Confirm(w http.ResponseWriter, r *http.Request) {
	session, ok := CurrentSession(r.Context())
	if !ok {
		internalError(w, r, errors.New("no session in context"), "confirm media mounted without RequireSession")
		return
	}
	id, ok := mediaID(w, r)
	if !ok {
		return
	}
	var req confirmMediaRequest
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	item, err := m.svc.Confirm(r.Context(), session.UserID, id, media.ConfirmInput(req))
	if err != nil {
		m.fail(w, r, err, "confirm media")
		return
	}
	httpx.JSON(w, http.StatusOK, toMediaResponse(item))
}

func (m *Media) Get(w http.ResponseWriter, r *http.Request) {
	id, ok := mediaID(w, r)
	if !ok {
		return
	}
	item, err := m.svc.Get(r.Context(), id)
	if err != nil {
		m.fail(w, r, err, "get media")
		return
	}
	httpx.JSON(w, http.StatusOK, toMediaResponse(item))
}

// URL answers ?variant=original|display (display by default) with a link that works for an hour.
func (m *Media) URL(w http.ResponseWriter, r *http.Request) {
	id, ok := mediaID(w, r)
	if !ok {
		return
	}
	variant := r.URL.Query().Get("variant")
	if variant == "" {
		variant = "display"
	}
	url, err := m.svc.URL(r.Context(), id, variant)
	if err != nil {
		m.fail(w, r, err, "media url")
		return
	}
	httpx.JSON(w, http.StatusOK, mediaURLResponse{URL: url})
}

// List answers ?event_id= with that event's album, each photo with its display link. Other filters aren't built.
func (m *Media) List(w http.ResponseWriter, r *http.Request) {
	raw := r.URL.Query().Get("event_id")
	if raw == "" {
		httpx.Error(w, http.StatusBadRequest, "validation_error", "event_id is required")
		return
	}
	eventID, err := uuid.Parse(raw)
	if err != nil {
		httpx.Error(w, http.StatusNotFound, "not_found", media.ErrEventNotFound.Error())
		return
	}
	items, err := m.svc.Album(r.Context(), eventID)
	if err != nil {
		m.fail(w, r, err, "list media")
		return
	}
	resp := albumResponse{Media: make([]albumItemResponse, 0, len(items))}
	for _, item := range items {
		resp.Media = append(resp.Media, albumItemResponse{mediaResponse: toMediaResponse(item.Media), URL: item.URL})
	}
	httpx.JSON(w, http.StatusOK, resp)
}

// Covers gives every event's cover and photo count in one answer, for the Events page.
func (m *Media) Covers(w http.ResponseWriter, r *http.Request) {
	covers, err := m.svc.Covers(r.Context())
	if err != nil {
		m.fail(w, r, err, "list covers")
		return
	}
	resp := coversResponse{Covers: make([]coverResponse, 0, len(covers))}
	for _, c := range covers {
		people := make([]eventPersonResponse, 0, len(c.People))
		for _, p := range c.People {
			people = append(people, eventPersonResponse(p))
		}
		resp.Covers = append(resp.Covers, coverResponse{EventID: c.EventID, Kind: c.Kind, URL: c.URL, Photos: c.Photos, Videos: c.Videos, People: people})
	}
	httpx.JSON(w, http.StatusOK, resp)
}

func (m *Media) Update(w http.ResponseWriter, r *http.Request) {
	id, ok := mediaID(w, r)
	if !ok {
		return
	}
	var req updateMediaRequest
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	item, err := m.svc.Update(r.Context(), id, media.Patch{Caption: family.Opt[*string](req.Caption), PersonIDs: family.Opt[[]uuid.UUID](req.PersonIDs)})
	if err != nil {
		m.fail(w, r, err, "update media")
		return
	}
	httpx.JSON(w, http.StatusOK, toMediaResponse(item))
}

func (m *Media) Delete(w http.ResponseWriter, r *http.Request) {
	id, ok := mediaID(w, r)
	if !ok {
		return
	}
	if err := m.svc.Delete(r.Context(), id); err != nil {
		m.fail(w, r, err, "delete media")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// AvatarUploadURL signs the upload of a new profile picture; SetAvatar then makes it the person's.
func (m *Media) AvatarUploadURL(w http.ResponseWriter, r *http.Request) {
	viewer, id, ok := avatarTarget(w, r)
	if !ok {
		return
	}
	var req avatarUploadRequest
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	up, err := m.svc.CreateAvatarUpload(r.Context(), viewer, id, media.AvatarInput(req))
	if err != nil {
		m.fail(w, r, err, "avatar upload")
		return
	}
	httpx.JSON(w, http.StatusCreated, uploadURLResponse{MediaID: up.MediaID, URL: up.Original.URL, Headers: up.Original.Headers})
}

func (m *Media) SetAvatar(w http.ResponseWriter, r *http.Request) {
	viewer, id, ok := avatarTarget(w, r)
	if !ok {
		return
	}
	var req setAvatarRequest
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	if err := m.svc.SetAvatar(r.Context(), viewer, id, req.MediaID, req.Width, req.Height); err != nil {
		m.fail(w, r, err, "set avatar")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (m *Media) RemoveAvatar(w http.ResponseWriter, r *http.Request) {
	viewer, id, ok := avatarTarget(w, r)
	if !ok {
		return
	}
	if err := m.svc.RemoveAvatar(r.Context(), viewer, id); err != nil {
		m.fail(w, r, err, "remove avatar")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func avatarTarget(w http.ResponseWriter, r *http.Request) (family.Viewer, uuid.UUID, bool) {
	viewer, ok := currentViewer(w, r)
	if !ok {
		return family.Viewer{}, uuid.Nil, false
	}
	id, ok := personID(w, r)
	return viewer, id, ok
}

func (m *Media) fail(w http.ResponseWriter, r *http.Request, err error, what string) {
	switch {
	case clientGone(r):
	case errors.Is(err, media.ErrForbidden):
		httpx.Error(w, http.StatusForbidden, "forbidden", err.Error())
	case errors.Is(err, family.ErrPersonNotFound):
		httpx.Error(w, http.StatusNotFound, "not_found", err.Error())
	case errors.Is(err, media.ErrInvalid):
		httpx.Error(w, http.StatusBadRequest, "validation_error", err.Error())
	case errors.Is(err, media.ErrNotFound), errors.Is(err, media.ErrEventNotFound):
		httpx.Error(w, http.StatusNotFound, "not_found", err.Error())
	case errors.Is(err, media.ErrNotUploaded):
		httpx.Error(w, http.StatusConflict, "not_uploaded", err.Error())
	case errors.Is(err, auth.ErrBusy):
		busy(w)
	default:
		internalError(w, r, err, what)
	}
}

func mediaID(w http.ResponseWriter, r *http.Request) (uuid.UUID, bool) {
	return pathID(w, r, "id", media.ErrNotFound)
}

func toMediaResponse(item media.Media) mediaResponse {
	people := make([]eventPersonResponse, 0, len(item.People))
	for _, p := range item.People {
		people = append(people, eventPersonResponse(p))
	}
	return mediaResponse{
		ID: item.ID, EventID: item.EventID, Kind: item.Kind, MimeType: item.MimeType, SizeBytes: item.SizeBytes,
		Caption: item.Caption, Width: item.Width, Height: item.Height, HasDisplay: item.HasDisplay, People: people,
		CreatedAt: item.CreatedAt,
	}
}
