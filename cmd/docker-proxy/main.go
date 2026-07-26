package main

import (
	"context"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/qunv/server-manager/remotee/internal/platform/buildinfo"
	"github.com/qunv/server-manager/remotee/internal/platform/dockerproxy"
)

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	readOnly, err := strconv.ParseBool(valueOr("DOCKER_PROXY_READ_ONLY", "false"))
	if err != nil {
		logger.Error("invalid Docker proxy read-only setting", "error", err)
		os.Exit(1)
	}
	proxy, err := dockerproxy.New(
		valueOr("DOCKER_PROXY_SOCKET", "/var/run/docker.sock"), readOnly, logger,
		splitValues(os.Getenv("DOCKER_PROXY_ALLOWED_BIND_ROOTS"))...,
	)
	if err != nil {
		logger.Error("initialize Docker proxy", "error", err)
		os.Exit(1)
	}
	server := &http.Server{
		Addr: valueOr("DOCKER_PROXY_LISTEN", ":2375"), Handler: proxy,
		ReadHeaderTimeout: 10 * time.Second, IdleTimeout: 90 * time.Second, MaxHeaderBytes: 64 << 10,
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	errCh := make(chan error, 1)
	go func() {
		build := buildinfo.Current()
		logger.Info("Docker proxy listening", "address", server.Addr, "read_only", readOnly, "version", build.Version, "commit", build.Commit)
		errCh <- server.ListenAndServe()
	}()
	select {
	case <-ctx.Done():
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if err := server.Shutdown(shutdownCtx); err != nil {
			logger.Error("Docker proxy shutdown failed", "error", err)
			os.Exit(1)
		}
	case err := <-errCh:
		if err != nil && err != http.ErrServerClosed {
			logger.Error("Docker proxy stopped", "error", err)
			os.Exit(1)
		}
	}
}

func splitValues(value string) []string {
	items := make([]string, 0)
	for _, item := range strings.Split(value, ",") {
		if item = strings.TrimSpace(item); item != "" {
			items = append(items, item)
		}
	}
	return items
}

func valueOr(name, fallback string) string {
	if value := os.Getenv(name); value != "" {
		return value
	}
	return fallback
}
