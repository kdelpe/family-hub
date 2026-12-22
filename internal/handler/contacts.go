package handler

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/google/uuid"

	"github.com/kdelpe/family-hub/internal/auth"
	"github.com/kdelpe/family-hub/internal/contacts"
	"github.com/kdelpe/family-hub/internal/family"
	"github.com/kdelpe/family-hub/internal/httpx"
)

type ContactsService interface {
	List(ctx context.Context, viewer family.Viewer, personID uuid.UUID) (contacts.Listing, error)
	Create(ctx context.Context, viewer family.Viewer, personID uuid.UUID, in contacts.ContactInput) (contacts.Contact, error)
	Update(ctx context.Context, viewer family.Viewer, personID, id uuid.UUID, patch contacts.ContactPatch) (contacts.Contact, error)
	Delete(ctx context.Context, viewer family.Viewer, personID, id uuid.UUID) error
	Ask(ctx context.Context, viewer family.Viewer, personID uuid.UUID, kind, note string) (string, error)
	Requests(ctx context.Context, viewer family.Viewer) ([]contacts.Request, error)
	Decide(ctx context.Context, viewer family.Viewer, id uuid.UUID, d contacts.Decision) error
	Directory(ctx context.Context, viewer family.Viewer, query string) ([]contacts.DirectoryEntry, error)
}

// Contacts serves /api/me/contacts (the viewer's own person) and /api/persons/{id}/contacts.
type Contacts struct {
	svc ContactsService
}

func NewContacts(svc ContactsService) *Contacts {
	return &Contacts{svc: svc}
}

type contactResponse struct {
	ID         uuid.UUID `json:"id"`
	Kind       string    `json:"kind"`
	Platform   *string   `json:"platform"`
	Label      *string   `json:"label"`
	Value      string    `json:"value"`
	Visibility string    `json:"visibility"`
	// Href is the only link a page may make of a social account (§5.2); null for anything else.
	Href          *string `json:"href"`
	SharedWithYou bool    `json:"shared_with_you"`
}

func toContactResponse(c contacts.Contact, sharedWithYou bool) contactResponse {
	return contactResponse{
		ID: c.ID, Kind: c.Kind, Platform: c.Platform, Label: c.Label, Value: c.Value, Visibility: c.Visibility,
		Href: contacts.ProfileLink(c.Platform, c.Value), SharedWithYou: sharedWithYou,
	}
}

// requestableResponse stands in for on_request rows the viewer can't see: the kind, never the value (§5.2).
type requestableResponse struct {
	Kind            string `json:"kind"`
	Requestable     bool   `json:"requestable"`
	MyRequestStatus string `json:"my_request_status"`
}

type contactsResponse struct {
	Contacts []any `json:"contacts"`
}

// myContactsResponse says whose rows they are: an admin can relink the login between two reads (§5.1).
type myContactsResponse struct {
	PersonID uuid.UUID `json:"person_id"`
	contactsResponse
}

type directoryResponse struct {
	People []directoryEntryResponse `json:"people"`
}

type directoryEntryResponse struct {
	ID            uuid.UUID  `json:"id"`
	FirstName     string     `json:"first_name"`
	LastName      *string    `json:"last_name"`
	Nickname      *string    `json:"nickname"`
	Side          *string    `json:"side"`
	HasAccount    bool       `json:"has_account"`
	AvatarMediaID *uuid.UUID `json:"avatar_media_id"`
	contactsResponse
}

type askRequest struct {
	Kind string `json:"kind"`
	Note string `json:"note"`
}

type askResponse struct {
	Kind            string `json:"kind"`
	MyRequestStatus string `json:"my_request_status"`
}

type requestsResponse struct {
	// Whose details were asked for, as in myContactsResponse.
	PersonID uuid.UUID         `json:"person_id"`
	Requests []requestResponse `json:"requests"`
}

type requestResponse struct {
	ID        uuid.UUID         `json:"id"`
	Kind      string            `json:"kind"`
	Status    string            `json:"status"`
	Note      *string           `json:"note"`
	CreatedAt time.Time         `json:"created_at"`
	DecidedAt *time.Time        `json:"decided_at"`
	From      requesterResponse `json:"from"`
}

type requesterResponse struct {
	PersonID uuid.UUID `json:"person_id"`
	Name     string    `json:"name"`
	Nickname *string   `json:"nickname"`
}

type createContactRequest struct {
	Kind       string  `json:"kind"`
	Platform   *string `json:"platform"`
	Label      *string `json:"label"`
	Value      string  `json:"value"`
	Visibility *string `json:"visibility"`
}

// Kind and platform never change, so a PATCH naming them is refused as an unknown field.
type updateContactRequest struct {
	Label      optional[*string] `json:"label"`
	Value      required[string]  `json:"value"`
	Visibility required[string]  `json:"visibility"`
}

func (c *Contacts) ListMine(w http.ResponseWriter, r *http.Request)   { c.list(w, r, true) }
func (c *Contacts) CreateMine(w http.ResponseWriter, r *http.Request) { c.create(w, r, true) }
func (c *Contacts) UpdateMine(w http.ResponseWriter, r *http.Request) { c.update(w, r, true) }
func (c *Contacts) DeleteMine(w http.ResponseWriter, r *http.Request) { c.delete(w, r, true) }
func (c *Contacts) ListFor(w http.ResponseWriter, r *http.Request)    { c.list(w, r, false) }
func (c *Contacts) CreateFor(w http.ResponseWriter, r *http.Request)  { c.create(w, r, false) }
func (c *Contacts) UpdateFor(w http.ResponseWriter, r *http.Request)  { c.update(w, r, false) }
func (c *Contacts) DeleteFor(w http.ResponseWriter, r *http.Request)  { c.delete(w, r, false) }

// Ask is POST /api/persons/{id}/contact-requests: the viewer asks for a phone or WhatsApp.
func (c *Contacts) Ask(w http.ResponseWriter, r *http.Request) {
	viewer, personID, ok := c.target(w, r, false)
	if !ok {
		return
	}
	var req askRequest
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	status, err := c.svc.Ask(r.Context(), viewer, personID, req.Kind, req.Note)
	if err != nil {
		c.fail(w, r, err, "ask for contact")
		return
	}
	httpx.JSON(w, http.StatusOK, askResponse{Kind: req.Kind, MyRequestStatus: status})
}

func (c *Contacts) ListRequests(w http.ResponseWriter, r *http.Request) {
	viewer, personID, ok := c.target(w, r, true)
	if !ok {
		return
	}
	requests, err := c.svc.Requests(r.Context(), viewer)
	if err != nil {
		c.fail(w, r, err, "list contact requests")
		return
	}
	resp := requestsResponse{PersonID: personID, Requests: make([]requestResponse, 0, len(requests))}
	for _, req := range requests {
		resp.Requests = append(resp.Requests, requestResponse{
			ID: req.ID, Kind: req.Kind, Status: req.Status, Note: req.Note, CreatedAt: req.CreatedAt, DecidedAt: req.DecidedAt,
			From: requesterResponse(req.From),
		})
	}
	httpx.JSON(w, http.StatusOK, resp)
}

func (c *Contacts) Share(w http.ResponseWriter, r *http.Request)   { c.decide(w, r, contacts.Share) }
func (c *Contacts) Decline(w http.ResponseWriter, r *http.Request) { c.decide(w, r, contacts.Decline) }
func (c *Contacts) Revoke(w http.ResponseWriter, r *http.Request)  { c.decide(w, r, contacts.Revoke) }

func (c *Contacts) decide(w http.ResponseWriter, r *http.Request, d contacts.Decision) {
	viewer, ok := currentViewer(w, r)
	if !ok {
		return
	}
	id, ok := pathID(w, r, "rid", contacts.ErrRequestNotFound)
	if !ok {
		return
	}
	if err := c.svc.Decide(r.Context(), viewer, id, d); err != nil {
		c.fail(w, r, err, "decide contact request")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// Directory is GET /api/directory: each person with exactly what their contacts list would show this viewer.
func (c *Contacts) Directory(w http.ResponseWriter, r *http.Request) {
	viewer, ok := currentViewer(w, r)
	if !ok {
		return
	}
	entries, err := c.svc.Directory(r.Context(), viewer, r.URL.Query().Get("q"))
	if err != nil {
		c.fail(w, r, err, "directory")
		return
	}
	resp := directoryResponse{People: make([]directoryEntryResponse, 0, len(entries))}
	for _, e := range entries {
		resp.People = append(resp.People, directoryEntryResponse{
			ID: e.ID, FirstName: e.FirstName, LastName: e.LastName, Nickname: e.Nickname, Side: e.Side, HasAccount: e.HasAccount, AvatarMediaID: e.AvatarMediaID, contactsResponse: toContactsResponse(e.Listing),
		})
	}
	httpx.JSON(w, http.StatusOK, resp)
}

func (c *Contacts) list(w http.ResponseWriter, r *http.Request, mine bool) {
	viewer, personID, ok := c.target(w, r, mine)
	if !ok {
		return
	}
	listing, err := c.svc.List(r.Context(), viewer, personID)
	if err != nil {
		c.fail(w, r, err, "list contacts")
		return
	}
	if mine {
		httpx.JSON(w, http.StatusOK, myContactsResponse{PersonID: personID, contactsResponse: toContactsResponse(listing)})
		return
	}
	httpx.JSON(w, http.StatusOK, toContactsResponse(listing))
}

func toContactsResponse(listing contacts.Listing) contactsResponse {
	resp := contactsResponse{Contacts: make([]any, 0, len(listing.Contacts)+len(listing.Requestable))}
	for _, contact := range listing.Contacts {
		resp.Contacts = append(resp.Contacts, toContactResponse(contact, !listing.Full && contact.Visibility == "on_request"))
	}
	for _, k := range listing.Requestable {
		resp.Contacts = append(resp.Contacts, requestableResponse{Kind: k.Kind, Requestable: true, MyRequestStatus: k.MyRequestStatus})
	}
	return resp
}

func (c *Contacts) create(w http.ResponseWriter, r *http.Request, mine bool) {
	viewer, personID, ok := c.target(w, r, mine)
	if !ok {
		return
	}
	var req createContactRequest
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	contact, err := c.svc.Create(r.Context(), viewer, personID, contacts.ContactInput(req))
	c.answer(w, r, http.StatusCreated, contact, err, "create contact")
}

func (c *Contacts) update(w http.ResponseWriter, r *http.Request, mine bool) {
	viewer, personID, ok := c.target(w, r, mine)
	if !ok {
		return
	}
	id, ok := contactID(w, r)
	if !ok {
		return
	}
	var req updateContactRequest
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	patch := contacts.ContactPatch{
		Label: family.Opt[*string](req.Label), Value: family.Opt[string](req.Value), Visibility: family.Opt[string](req.Visibility),
	}
	contact, err := c.svc.Update(r.Context(), viewer, personID, id, patch)
	c.answer(w, r, http.StatusOK, contact, err, "update contact")
}

func (c *Contacts) delete(w http.ResponseWriter, r *http.Request, mine bool) {
	viewer, personID, ok := c.target(w, r, mine)
	if !ok {
		return
	}
	id, ok := contactID(w, r)
	if !ok {
		return
	}
	if err := c.svc.Delete(r.Context(), viewer, personID, id); err != nil {
		c.fail(w, r, err, "delete contact")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// target is the viewer and the person the request is about: their own for /me, else the one in the path.
func (c *Contacts) target(w http.ResponseWriter, r *http.Request, mine bool) (family.Viewer, uuid.UUID, bool) {
	viewer, ok := currentViewer(w, r)
	if !ok {
		return family.Viewer{}, uuid.Nil, false
	}
	if !mine {
		id, ok := personID(w, r)
		return viewer, id, ok
	}
	id, err := contacts.Mine(viewer)
	if err != nil {
		c.fail(w, r, err, "my contacts")
		return family.Viewer{}, uuid.Nil, false
	}
	return viewer, id, true
}

func (c *Contacts) answer(w http.ResponseWriter, r *http.Request, status int, contact contacts.Contact, err error, what string) {
	if err != nil {
		c.fail(w, r, err, what)
		return
	}
	httpx.JSON(w, status, toContactResponse(contact, false))
}

func (c *Contacts) fail(w http.ResponseWriter, r *http.Request, err error, what string) {
	var limited *auth.RateLimitedError
	switch {
	case clientGone(r):
	case errors.As(err, &limited):
		httpx.TooManyRequests(w, limited.RetryAfter)
	case errors.Is(err, contacts.ErrInvalidContact), errors.Is(err, contacts.ErrInvalidRequest), errors.Is(err, family.ErrInvalidFilter):
		httpx.Error(w, http.StatusBadRequest, "validation_error", err.Error())
	case errors.Is(err, contacts.ErrWrongState):
		httpx.Error(w, http.StatusConflict, "conflict", err.Error())
	case errors.Is(err, family.ErrPersonNotFound), errors.Is(err, contacts.ErrContactNotFound), errors.Is(err, contacts.ErrRequestNotFound):
		httpx.Error(w, http.StatusNotFound, "not_found", err.Error())
	case errors.Is(err, contacts.ErrLoginGone):
		unauthorized(w)
	case errors.Is(err, contacts.ErrNotYours), errors.Is(err, contacts.ErrNotLinked):
		httpx.Error(w, http.StatusForbidden, "forbidden", err.Error())
	case errors.Is(err, auth.ErrBusy):
		busy(w)
	default:
		internalError(w, r, err, what)
	}
}

func contactID(w http.ResponseWriter, r *http.Request) (uuid.UUID, bool) {
	return pathID(w, r, "cid", contacts.ErrContactNotFound)
}
