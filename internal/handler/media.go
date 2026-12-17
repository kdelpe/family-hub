package handler

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/google/uuid"

	"github.com/kdelpe/family-hub/internal/auth"
	"github.com/kdelpe/family-hub/internal/httpx"
	"github.com/kdelpe/family-hub/internal/media"
)

type MediaService interface {
	CreateUpload(ctx context.Context, uploaderID uuid.UUID, in media.UploadInput) (media.Upload, error)
	Confirm(ctx context.Context, uploaderID, id uuid.UUID, in media.ConfirmInput) (media.Media, error)
	Get(ctx context.Context, id uuid.UUID) (media.Media, error)
	URL(ctx context.Context, id uuid.UUID, variant string) (string, error)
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

type mediaURLResponse struct {
	URL string `json:"url"`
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

func (m *Media) fail(w http.ResponseWriter, r *http.Request, err error, what string) {
	switch {
	case clientGone(r):
	case errors.Is(err, media.ErrInvalid):
		httpx.Error(w, http.StatusBadRequest, "validation_error", err.Error())
	case errors.Is(err, media.ErrNotFound):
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
