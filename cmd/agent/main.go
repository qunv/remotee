package main

import (
	"context"
	"log/slog"
	"os"
	"os/signal"
	"syscall"

	"github.com/qunv/remotee/internal/agent"
)

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	cfg, err := agent.ConfigFromEnvironment()
	if err != nil {
		logger.Error("load Remotee agent config", "error", err)
		os.Exit(1)
	}
	service, err := agent.New(cfg, logger)
	if err != nil {
		logger.Error("initialize Remotee agent", "error", err)
		os.Exit(1)
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := service.Run(ctx); err != nil {
		logger.Error("Remotee agent stopped", "error", err)
		os.Exit(1)
	}
}
