package database

import (
	"context"
	"errors"
	"fmt"
	"net/url"

	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

// UniqueViolation is the SQLSTATE Postgres returns when an insert or update breaks a unique constraint.
const UniqueViolation = "23505"

// UsersEmailKey is the unique constraint on users.email.
const UsersEmailKey = "users_email_key"

// IsUniqueViolation reports whether err broke the named unique constraint.
func IsUniqueViolation(err error, constraint string) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == UniqueViolation && pgErr.ConstraintName == constraint
}

var errInvalidConnString = errors.New("DATABASE_URL is not a valid connection string")

// NewPool opens the app's connection pool and fails unless the database answers.
func NewPool(ctx context.Context, databaseURL string) (*pgxpool.Pool, error) {
	// pgx's redaction of the password is best effort, so its error is dropped.
	cfg, err := pgxpool.ParseConfig(databaseURL)
	if err != nil {
		return nil, errInvalidConnString
	}
	// Checked on the URL, not the config: pgx reads an explicit connect_timeout=0 as unset.
	if u, err := url.Parse(databaseURL); err == nil && !u.Query().Has("connect_timeout") {
		cfg.ConnConfig.ConnectTimeout = connectTimeout
	}
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return nil, fmt.Errorf("database pool: %w", err)
	}
	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		return nil, fmt.Errorf("database: %w", err)
	}
	return pool, nil
}
