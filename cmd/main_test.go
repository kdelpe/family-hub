package main

import (
	"bytes"
	"context"
	"io"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/kdelpe/family-hub/internal/admin"
	"github.com/kdelpe/family-hub/internal/testdb"
)

func TestRun(t *testing.T) {
	tests := []struct {
		name       string
		args       []string
		wantErr    error
		wantErrMsg string
		wantStdout string
	}{
		{name: "no args defaults to serve", args: nil, wantErrMsg: "serve: invalid config: DATABASE_URL is required"},
		{name: "serve needs a config", args: []string{"serve"}, wantErrMsg: "serve: invalid config: DATABASE_URL is required"},
		{name: "migrate needs a config", args: []string{"migrate", "up"}, wantErrMsg: "DATABASE_URL is required"},
		{name: "migrate bad args", args: []string{"migrate", "sideways"}, wantErr: errMigrateUsage, wantErrMsg: "migrate:"},
		{name: "migrate down is not a command", args: []string{"migrate", "down"}, wantErr: errMigrateUsage, wantErrMsg: "migrate:"},
		{name: "admin create bad args", args: []string{"admin", "create"}, wantErr: admin.ErrCreateUsage, wantErrMsg: "admin create:"},
		{name: "admin -h prints usage", args: []string{"admin", "-h"}, wantStdout: "usage: family-hub admin create --email ADDR\n"},
		{name: "admin without a subcommand", args: []string{"admin"}, wantErr: admin.ErrCreateUsage, wantErrMsg: "admin:"},
		{name: "admin unknown subcommand", args: []string{"admin", "delete"}, wantErr: admin.ErrCreateUsage, wantErrMsg: "admin:"},
		{name: "-h prints usage", args: []string{"-h"}, wantStdout: usage},
		{name: "--help prints usage", args: []string{"--help"}, wantStdout: usage},
		{name: "help prints usage", args: []string{"help"}, wantStdout: usage},
		{name: "unknown command", args: []string{"bogus"}, wantErrMsg: `unknown command "bogus"`},
		{name: "unknown flag", args: []string{"-v"}, wantErrMsg: `unknown command "-v"`},
		{name: "empty command", args: []string{""}, wantErrMsg: `unknown command ""`},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Setenv("DATABASE_URL", "")
			var stdout bytes.Buffer

			err := run(t.Context(), tt.args, &stdout)

			if tt.wantErrMsg == "" {
				require.NoError(t, err)
			} else {
				require.Error(t, err)
				assert.Contains(t, err.Error(), tt.wantErrMsg)
			}
			if tt.wantErr != nil {
				assert.ErrorIs(t, err, tt.wantErr)
			}
			assert.Equal(t, tt.wantStdout, stdout.String())
		})
	}
}

func TestRunCutShortBySignal(t *testing.T) {
	tests := []struct {
		name    string
		args    []string
		wantErr bool
	}{
		{name: "serve stops cleanly, even before listening", args: []string{"serve"}},
		{name: "migrate up fails", args: []string{"migrate", "up"}, wantErr: true},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			for _, name := range []string{
				"HTTP_ADDR", "AUTO_MIGRATE", "COOKIE_SECURE", "TRUSTED_PROXY", "SMTP_USER", "SMTP_PASS", "MAIL_FROM",
				"S3_ENDPOINT", "S3_PUBLIC_ENDPOINT", "S3_PATH_STYLE", "MAX_UPLOAD_BYTES",
			} {
				t.Setenv(name, "")
			}
			t.Setenv("DATABASE_URL", testdb.UnreachableURL)
			t.Setenv("SMTP_HOST", "localhost")
			t.Setenv("SMTP_PORT", "1025")
			t.Setenv("BASE_URL", "http://localhost:5173")
			for name, value := range map[string]string{"S3_REGION": "garage", "S3_BUCKET": "b", "S3_ACCESS_KEY_ID": "k", "S3_SECRET_ACCESS_KEY": "s"} {
				t.Setenv(name, value)
			}
			ctx, cancel := context.WithCancel(t.Context())
			cancel()

			err := run(ctx, tt.args, io.Discard)

			if tt.wantErr {
				assert.ErrorIs(t, err, context.Canceled)
			} else {
				assert.NoError(t, err)
			}
		})
	}
}
