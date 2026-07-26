package main

import (
	"context"
	"log/slog"
	"os"

	"github.com/qunv/server-manager/remotee/internal/platform/config"
	"github.com/qunv/server-manager/remotee/internal/platform/migrate"
	"github.com/qunv/server-manager/remotee/internal/platform/postgres"
)

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	ctx := context.Background()
	cfg, err := config.Load()
	if err != nil {
		logger.Error("load configuration", "error", err)
		os.Exit(1)
	}
	db, err := postgres.Open(ctx, cfg.Database, logger)
	if err != nil {
		logger.Error("open database", "error", err)
		os.Exit(1)
	}
	defer db.Close()
	if err := migrate.Apply(ctx, db.Pool()); err != nil {
		logger.Error("apply migrations", "error", err)
		os.Exit(1)
	}
	logger.Info("migrations applied", "database", cfg.Database.Name)
}
