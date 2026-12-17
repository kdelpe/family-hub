// Package storage is the media bucket. Bytes never pass through the app: the browser uploads and downloads with
// presigned URLs, and the server only checks what arrived and deletes.
package storage

import (
	"context"
	"errors"
)

// Storage is what the media service needs from a bucket.
type Storage interface {
	// PresignPut signs an upload of exactly size bytes; the bucket refuses any other length.
	PresignPut(ctx context.Context, key, contentType string, size int64) (Upload, error)
	PresignGet(ctx context.Context, key string) (string, error)
	Head(ctx context.Context, key string) (Object, error)
	Delete(ctx context.Context, key string) error
}

// Upload is a presigned PUT. Headers holds what the browser must send as signed; it sets Content-Length itself.
type Upload struct {
	URL     string
	Headers map[string]string
}

type Object struct {
	Size        int64
	ContentType string
}

var (
	ErrNotFound = errors.New("storage: no such object")
	ErrNoSize   = errors.New("storage: an upload needs a size above zero")
)
