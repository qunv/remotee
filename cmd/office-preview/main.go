package main

import (
	"context"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"syscall"
	"time"

	"github.com/qunv/server-manager/remotee/internal/officeworker"
	"github.com/qunv/server-manager/remotee/internal/platform/buildinfo"
)

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	service, err := officeworker.New(officeworker.Options{
		Token:          os.Getenv("OFFICE_PREVIEW_TOKEN"),
		Binary:         valueOr("OFFICE_PREVIEW_BINARY", "libreoffice"),
		MaxInputBytes:  int64Value("OFFICE_PREVIEW_MAX_INPUT_BYTES", 64<<20),
		MaxOutputBytes: int64Value("OFFICE_PREVIEW_MAX_OUTPUT_BYTES", 128<<20),
		Timeout:        time.Duration(intValue("OFFICE_PREVIEW_TIMEOUT_SECONDS", 120)) * time.Second,
		Concurrency:    intValue("OFFICE_PREVIEW_CONCURRENCY", 1),
		Logger:         logger,
	})
	if err != nil {
		logger.Error("initialize Office preview worker", "error", err)
		os.Exit(1)
	}
	server := &http.Server{
		Addr:              valueOr("OFFICE_PREVIEW_LISTEN", ":8081"),
		Handler:           service.Handler(),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       3 * time.Minute,
		WriteTimeout:      3 * time.Minute,
		IdleTimeout:       30 * time.Second,
		MaxHeaderBytes:    32 << 10,
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	errCh := make(chan error, 1)
	go func() {
		build := buildinfo.Current()
		logger.Info("Office preview worker listening", "address", server.Addr, "version", build.Version, "commit", build.Commit)
		errCh <- server.ListenAndServe()
	}()
	select {
	case <-ctx.Done():
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if err := server.Shutdown(shutdownCtx); err != nil {
			logger.Error("Office preview worker shutdown failed", "error", err)
			os.Exit(1)
		}
	case err := <-errCh:
		if err != nil && err != http.ErrServerClosed {
			logger.Error("Office preview worker stopped", "error", err)
			os.Exit(1)
		}
	}
}

func valueOr(name, fallback string) string {
	if value := os.Getenv(name); value != "" {
		return value
	}
	return fallback
}

func intValue(name string, fallback int) int {
	value := os.Getenv(name)
	if value == "" {
		return fallback
	}
	parsed, err := strconv.Atoi(value)
	if err != nil || parsed <= 0 {
		return fallback
	}
	return parsed
}

func int64Value(name string, fallback int64) int64 {
	value := os.Getenv(name)
	if value == "" {
		return fallback
	}
	parsed, err := strconv.ParseInt(value, 10, 64)
	if err != nil || parsed <= 0 {
		return fallback
	}
	return parsed
}
