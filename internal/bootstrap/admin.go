package bootstrap

import (
	"context"
	"errors"
	"fmt"
	"log/slog"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/qunv/server-manager/remotee/internal/platform/config"
)

var ErrAdminPasswordRequired = errors.New("bootstrap admin password is required")

type adminStore interface {
	EnsureAdmin(context.Context, config.BootstrapConfig) (bool, error)
}

type postgresAdminStore struct {
	pool *pgxpool.Pool
}

func EnsureAdmin(ctx context.Context, pool *pgxpool.Pool, cfg config.BootstrapConfig, logger *slog.Logger) error {
	return ensureAdmin(ctx, postgresAdminStore{pool: pool}, cfg, logger)
}

func ensureAdmin(ctx context.Context, store adminStore, cfg config.BootstrapConfig, logger *slog.Logger) error {
	cfg = cfg.Normalized()
	created, err := store.EnsureAdmin(ctx, cfg)
	if err != nil {
		if errors.Is(err, ErrAdminPasswordRequired) {
			return fmt.Errorf("database has no active administrator; set SERVER_MANAGER_BOOTSTRAP_ADMIN_PASSWORD for the first startup: %w", err)
		}
		return fmt.Errorf("ensure bootstrap administrator: %w", err)
	}
	if created && logger != nil {
		logger.Info("bootstrap administrator created", "username", cfg.AdminUsername)
	}
	return nil
}

func (s postgresAdminStore) EnsureAdmin(ctx context.Context, cfg config.BootstrapConfig) (bool, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return false, err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if _, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock(hashtext('remotee_bootstrap_admin'))"); err != nil {
		return false, err
	}
	var exists bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM app_users WHERE role='admin' AND active=TRUE)`).Scan(&exists); err != nil {
		return false, err
	}
	if exists {
		return false, tx.Commit(ctx)
	}
	if cfg.AdminPassword == "" {
		return false, ErrAdminPasswordRequired
	}
	var id int64
	err = tx.QueryRow(ctx, `INSERT INTO app_users(username,display_name,password_hash,role,active)
VALUES($1,$2,crypt($3,gen_salt('bf')),'admin',TRUE)
RETURNING id`, cfg.AdminUsername, cfg.AdminDisplayName, cfg.AdminPassword).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, fmt.Errorf("bootstrap administrator was not created")
	}
	if err != nil {
		return false, err
	}
	if err := tx.Commit(ctx); err != nil {
		return false, err
	}
	return true, nil
}
