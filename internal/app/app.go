package app

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/rs/zerolog"

	"github.com/kdelpe/family-hub/internal/admin"
	"github.com/kdelpe/family-hub/internal/auth"
	"github.com/kdelpe/family-hub/internal/config"
	"github.com/kdelpe/family-hub/internal/contacts"
	"github.com/kdelpe/family-hub/internal/database"
	"github.com/kdelpe/family-hub/internal/event"
	"github.com/kdelpe/family-hub/internal/family"
	"github.com/kdelpe/family-hub/internal/handler"
	"github.com/kdelpe/family-hub/internal/httpx"
	"github.com/kdelpe/family-hub/internal/mail"
	"github.com/kdelpe/family-hub/internal/media"
	"github.com/kdelpe/family-hub/internal/ratelimit"
	"github.com/kdelpe/family-hub/internal/reminder"
	"github.com/kdelpe/family-hub/internal/router"
	"github.com/kdelpe/family-hub/internal/storage"
	"github.com/kdelpe/family-hub/internal/story"
)

const (
	readHeaderTimeout = 5 * time.Second
	readTimeout       = 15 * time.Second
	writeTimeout      = 60 * time.Second
	idleTimeout       = 2 * time.Minute
	// Under docker stop's default 10s grace before SIGKILL.
	shutdownTimeout = 8 * time.Second
	// Short, so with shutdownTimeout and the unwinding after it, shutdown stays inside docker stop's grace.
	resetsCloseGrace = 500 * time.Millisecond

	loginsPerIP         = 20
	loginsPerIPWindow   = 15 * time.Minute
	forgotsPerIP        = 20
	forgotsPerIPWindow  = time.Hour
	resetsPerIP         = 10
	resetsPerIPWindow   = time.Minute
	previewsPerIP       = 10
	previewsPerIPWindow = time.Minute
	stopsPerIP          = 10
	stopsPerIPWindow    = time.Minute
	confirmsPerIP       = 10
	confirmsPerIPWindow = time.Minute
	accessPerIP         = 20
	accessPerIPWindow   = time.Hour
)

// Run serves until ctx is canceled: a clean stop even before the port opens, but not during
// AUTO_MIGRATE. The port opens only once the app can answer, so callers never hang on it.
func Run(ctx context.Context, cfg config.Config) error {
	if cfg.AutoMigrate {
		if err := database.MigrateUp(ctx, cfg.DatabaseURL); err != nil {
			return err
		}
	}
	err := connectAndServe(ctx, cfg)
	if ctx.Err() != nil && errors.Is(err, context.Canceled) {
		zerolog.Ctx(ctx).Info().Msg("stopped")
		return nil
	}
	return err
}

func connectAndServe(ctx context.Context, cfg config.Config) error {
	pool, err := database.NewPool(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()
	cleanupCtx, stopCleanup := context.WithCancel(ctx)
	cleanupDone := make(chan struct{})
	go func() {
		defer close(cleanupDone)
		auth.NewCleanup(pool).Run(cleanupCtx)
	}()
	defer func() {
		stopCleanup()
		<-cleanupDone
	}()
	ln, err := (&net.ListenConfig{}).Listen(ctx, "tcp", cfg.HTTPAddr)
	if err != nil {
		return fmt.Errorf("listen: %w", err)
	}
	zerolog.Ctx(ctx).Info().Str("addr", ln.Addr().String()).Msg("listening")
	mailer := mail.NewSMTP(cfg.SMTP)
	store := storage.NewS3(cfg.Media.Storage)
	srv, resets, err := newServer(ctx, pool, mailer, store, cfg)
	if err != nil {
		return err
	}
	mediaCleanupCtx, stopMediaCleanup := context.WithCancel(ctx)
	mediaCleanupDone := make(chan struct{})
	go func() {
		defer close(mediaCleanupDone)
		media.NewCleanup(pool, store).Run(mediaCleanupCtx)
	}()
	defer func() {
		stopMediaCleanup()
		<-mediaCleanupDone
	}()
	// Only once listening, so a start-up that fails mails no one; stopped before the pool closes.
	remindersCtx, stopReminders := context.WithCancel(ctx)
	remindersDone := make(chan struct{})
	go func() {
		defer close(remindersDone)
		reminder.New(pool, mailer, cfg.BaseURL, cfg.Timezone).Run(remindersCtx)
	}()
	defer func() {
		stopReminders()
		<-remindersDone
	}()
	err = serve(ctx, srv, ln, shutdownTimeout)
	// Before the pool closes: a reset still sending needs it.
	resets.Close(resetsCloseGrace)
	return err
}

func newServer(ctx context.Context, pool *pgxpool.Pool, mailer mail.Mailer, store *storage.S3, cfg config.Config) (*http.Server, *auth.Resets, error) {
	cookie := handler.NewSessionCookie(cfg.CookieSecure)
	svc := auth.NewService(pool, auth.NewHasher())
	resets := auth.NewResets(svc, mailer, cfg.BaseURL)
	familySvc := family.NewService(pool)
	mediaOrigin, err := store.PublicOrigin(ctx)
	if err != nil {
		return nil, nil, fmt.Errorf("media origin: %w", err)
	}
	routes := router.New(
		router.Handlers{
			Health:      handler.NewHealth(pool),
			Auth:        handler.NewAuth(svc, resets, cookie),
			EmailChange: handler.NewEmailChange(auth.NewEmailChanges(svc, mailer, cfg.BaseURL), cookie),
			Account:     handler.NewAccount(auth.NewAccountClosures(svc, mailer), cookie),
			Admin:       handler.NewAdmin(admin.NewUsers(pool, mailer, cfg.BaseURL)),
			Family:      handler.NewFamily(familySvc),
			Contacts:    handler.NewContacts(contacts.NewService(pool)),
			Access:      handler.NewAccess(admin.NewAccessRequests(pool)),
			Home:        handler.NewHome(familySvc, cfg.Timezone),
			Events:      handler.NewEvents(event.NewService(pool)),
			Media:       handler.NewMedia(media.NewService(pool, store, cfg.Media.MaxUploadBytes)),
			Stories:     handler.NewStories(story.NewService(pool)),
			Emails:      handler.NewEmails(reminder.NewSettings(pool)),
		},
		router.Middleware{
			RequireSession: handler.NewSessionGate(auth.NewSessions(pool), cookie).Require,
			LimitLogin:     httpx.LimitByIP(ratelimit.New(loginsPerIP, loginsPerIPWindow)),
			LimitForgot:    httpx.LimitByIP(ratelimit.New(forgotsPerIP, forgotsPerIPWindow)),
			LimitReset:     httpx.LimitByIP(ratelimit.New(resetsPerIP, resetsPerIPWindow)),
			LimitPreview:   httpx.LimitByIP(ratelimit.New(previewsPerIP, previewsPerIPWindow)),
			LimitAccess:    httpx.LimitByIP(ratelimit.New(accessPerIP, accessPerIPWindow)),
			LimitStop:      httpx.LimitByIP(ratelimit.New(stopsPerIP, stopsPerIPWindow)),
			LimitConfirm:   httpx.LimitByIP(ratelimit.New(confirmsPerIP, confirmsPerIPWindow)),
			TrustedProxy:   cfg.TrustedProxy,
			MediaOrigin:    mediaOrigin,
		},
	)
	srv := &http.Server{
		Handler:           routes,
		ReadHeaderTimeout: readHeaderTimeout,
		ReadTimeout:       readTimeout,
		WriteTimeout:      writeTimeout,
		IdleTimeout:       idleTimeout,
	}
	return srv, resets, nil
}

func serve(ctx context.Context, srv *http.Server, ln net.Listener, grace time.Duration) error {
	served := make(chan error, 1)
	go func() { served <- srv.Serve(ln) }()

	select {
	case err := <-served:
		// Serve leaves accepted connections open; closing them cancels those requests too.
		_ = srv.Close()
		return fmt.Errorf("http: %w", err)
	case <-ctx.Done():
	}

	shutdownCtx, cancel := context.WithTimeout(context.Background(), grace)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		// Closing the connections cancels the requests' contexts, so their queries give back pool connections.
		_ = srv.Close()
		return fmt.Errorf("shutdown: %w", err)
	}
	if err := <-served; !errors.Is(err, http.ErrServerClosed) {
		return fmt.Errorf("http: %w", err)
	}
	zerolog.Ctx(ctx).Info().Msg("stopped")
	return nil
}
