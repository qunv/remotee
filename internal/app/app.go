package app

import (
	"context"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"github.com/qunv/server-manager/remotee/internal/audit"
	"github.com/qunv/server-manager/remotee/internal/auth"
	"github.com/qunv/server-manager/remotee/internal/bootstrap"
	"github.com/qunv/server-manager/remotee/internal/chat"
	"github.com/qunv/server-manager/remotee/internal/dockerops"
	"github.com/qunv/server-manager/remotee/internal/files"
	"github.com/qunv/server-manager/remotee/internal/operations"
	"github.com/qunv/server-manager/remotee/internal/platform/buildinfo"
	"github.com/qunv/server-manager/remotee/internal/platform/config"
	platformdocker "github.com/qunv/server-manager/remotee/internal/platform/docker"
	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
	platformmetrics "github.com/qunv/server-manager/remotee/internal/platform/metrics"
	"github.com/qunv/server-manager/remotee/internal/platform/migrate"
	"github.com/qunv/server-manager/remotee/internal/platform/observability"
	"github.com/qunv/server-manager/remotee/internal/platform/postgres"
	"github.com/qunv/server-manager/remotee/internal/privatedrive"
	"github.com/qunv/server-manager/remotee/internal/profilemedia"
	"github.com/qunv/server-manager/remotee/internal/security"
	"github.com/qunv/server-manager/remotee/internal/settings"
	"github.com/qunv/server-manager/remotee/internal/sharing"
	"github.com/qunv/server-manager/remotee/internal/sites"
	"github.com/qunv/server-manager/remotee/internal/stacks"
	"github.com/qunv/server-manager/remotee/internal/staticweb"
	"github.com/qunv/server-manager/remotee/internal/systemmetrics"
	"github.com/qunv/server-manager/remotee/internal/users"
)

func Run(ctx context.Context, logger *slog.Logger) error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}

	db, err := postgres.Open(ctx, cfg.Database, logger)
	if err != nil {
		return err
	}
	defer db.Close()
	if err := migrate.Apply(ctx, db.Pool()); err != nil {
		return fmt.Errorf("apply remotee migrations: %w", err)
	}
	if err := bootstrap.EnsureAdmin(ctx, db.Pool(), cfg.Bootstrap, logger); err != nil {
		return err
	}
	cfg.Bootstrap.AdminPassword = ""

	native := http.NewServeMux()
	registry := observability.New()
	auditService := audit.New(db.Pool(), logger)
	mediaStore := profilemedia.New(profileMediaRoot(cfg))
	authService := auth.New(db.Pool(), cfg, auditService, mediaStore.URL)
	authService.Register(native)
	auditService.Register(native, authService.Authorize)
	operations.New(db.Pool(), registry).Register(native, authService.Authorize)
	sites.New(db.Pool(), auditService).Register(native, authService.Authorize)
	settings.New(db.Pool(), auditService).Register(native, authService.Authorize)
	users.New(db.Pool(), auditService, mediaStore, authService).Register(native, authService.Authorize)
	security.New(
		db.Pool(), authService, auditService, cfg.Security.SecretKey,
		cfg.Security.ReauthenticationWindowSeconds, cfg.Security.TrustProxyHeaders,
	).Register(native, authService.Authorize)
	metricsService := systemmetrics.New(db.Pool(), platformmetrics.NewFromEnvironment(), logger)
	metricsService.Register(native, authService.Authorize)
	metricsService.Start(ctx)
	dockerClient, err := platformdocker.New(cfg.Docker.Endpoint(), cfg.Docker.ReadOnly, cfg.Docker.RequestTimeout())
	if err != nil {
		return fmt.Errorf("initialize Docker API client: %w", err)
	}
	dockerops.New(dockerClient, auditService).Register(native, authService.Authorize)
	composeManager, err := stacks.NewComposeManager(cfg.Docker.StackRoot, cfg.Docker.ComposeImportRoots, cfg.Docker.Endpoint())
	if err != nil {
		return fmt.Errorf("initialize Docker Compose manager: %w", err)
	}
	stacks.NewService(
		stacks.NewRepository(db.Pool(), cfg.Docker.StackSecretKey), composeManager,
		dockerClient, auditService, cfg.Docker,
	).Register(native, authService.Authorize)
	chatService, err := chat.New(db.Pool(), cfg.Files.Root, cfg.Files.MaxUploadBytes)
	if err != nil {
		return fmt.Errorf("initialize chat storage: %w", err)
	}
	chatService.Register(native, authService.Authorize)
	driveStore, err := privatedrive.New(cfg.Files.Root)
	if err != nil {
		return fmt.Errorf("initialize Private Drive state store: %w", err)
	}
	fileService := files.New(db.Pool(), cfg.Files, logger, auditService, driveStore)
	fileService.Register(native, authService.Authorize)
	fileService.Start(ctx)
	privateDriveService := privatedrive.NewService(
		driveStore, db.Pool(), auditService, logger, cfg.Files.MaxUploadBytes,
		privatedrive.OfficePreviewOptions{
			Binary: cfg.Files.OfficePreviewBinary, ServiceURL: cfg.Files.OfficePreviewServiceURL,
			ServiceToken: cfg.Files.OfficePreviewServiceToken, MaxInputBytes: cfg.Files.OfficePreviewInputLimit(),
			MaxOutputBytes: cfg.Files.OfficePreviewOutputLimit(), Timeout: cfg.Files.OfficePreviewTimeout(),
			CacheRetention: cfg.Files.OfficePreviewCacheRetention(), Concurrency: cfg.Files.OfficePreviewWorkers(),
		}, cfg.Security.TrustProxyHeaders,
	)
	privateDriveService.Register(native, authService.Authorize)
	privateDriveService.Start(ctx)
	sharingService := sharing.NewService(
		sharing.NewRepository(db.Pool()), driveStore, authService, auditService, logger,
		cfg.Files.MaxUploadBytes, cfg.Security.TrustProxyHeaders, cfg.Security.SecureCookies,
	)
	sharingService.Register(native, authService.Authorize)
	sharingService.Start(ctx)

	native.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) {
		_ = httpx.OK(w, map[string]any{"status": "ok", "service": "remotee", "build": buildinfo.Current()})
	})
	native.HandleFunc("GET /readyz", func(w http.ResponseWriter, r *http.Request) {
		pingCtx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()
		if err := db.Ping(pingCtx); err != nil {
			httpx.WriteError(w, httpx.ServiceUnavailable("Database chưa sẵn sàng.", err))
			return
		}
		_ = httpx.OK(w, map[string]any{"status": "ready", "version": buildinfo.Current().Version})
	})
	if cfg.Observability.MetricsToken != "" {
		native.Handle("GET /metrics", registry.MetricsHandler(cfg.Observability.MetricsToken))
	}

	staticMux := http.NewServeMux()
	if err := staticweb.Register(staticMux, cfg.UI.Root); err != nil {
		return fmt.Errorf("register static UI: %w", err)
	}
	router := newRouter(native, staticMux)

	handler := httpx.Chain(
		router,
		func(next http.Handler) http.Handler { return httpx.Recover(logger, next) },
		httpx.WithRequestID,
		registry.Middleware,
		func(next http.Handler) http.Handler { return httpx.RequestLog(logger, next) },
		httpx.SecurityHeaders,
		httpx.LimitRequestBody(cfg.Server.RequestBodyLimit(cfg.Files)),
	)
	server := &http.Server{
		Addr:              cfg.Server.Address(),
		Handler:           handler,
		ReadHeaderTimeout: cfg.Server.ReadHeaderTimeout(),
		ReadTimeout:       cfg.Server.ReadTimeout(),
		WriteTimeout:      cfg.Server.WriteTimeout(),
		IdleTimeout:       cfg.Server.IdleTimeout(),
		MaxHeaderBytes:    cfg.Server.HeaderLimit(),
	}
	errCh := make(chan error, 1)
	go func() {
		build := buildinfo.Current()
		logger.Info("remotee listening", "address", server.Addr, "mode", "go-only", "version", build.Version, "commit", build.Commit, "dirty", build.Dirty)
		errCh <- server.ListenAndServe()
	}()

	select {
	case <-ctx.Done():
		shutdownCtx, cancel := context.WithTimeout(context.Background(), cfg.Server.ShutdownTimeout())
		defer cancel()
		return server.Shutdown(shutdownCtx)
	case err := <-errCh:
		if err == http.ErrServerClosed {
			return nil
		}
		return err
	}
}

func profileMediaRoot(cfg config.Config) string {
	if value := os.Getenv("PROFILE_MEDIA_ROOT"); value != "" {
		return value
	}
	return filepath.Join(filepath.Dir(cfg.SourcePath), "profile-media")
}
