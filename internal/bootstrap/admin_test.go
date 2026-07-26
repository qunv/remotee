package bootstrap

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/qunv/server-manager/remotee/internal/platform/config"
)

type fakeAdminStore struct {
	created bool
	err     error
	cfg     config.BootstrapConfig
}

func (s *fakeAdminStore) EnsureAdmin(_ context.Context, cfg config.BootstrapConfig) (bool, error) {
	s.cfg = cfg
	return s.created, s.err
}

func TestEnsureAdminUsesNormalizedIdentity(t *testing.T) {
	store := &fakeAdminStore{created: true}
	if err := ensureAdmin(context.Background(), store, config.BootstrapConfig{AdminPassword: "strong-bootstrap-password"}, nil); err != nil {
		t.Fatal(err)
	}
	if store.cfg.AdminUsername != "admin" || store.cfg.AdminDisplayName != "Administrator" {
		t.Fatalf("normalized bootstrap identity = %+v", store.cfg)
	}
}

func TestEnsureAdminExplainsMissingFirstBootPassword(t *testing.T) {
	store := &fakeAdminStore{err: ErrAdminPasswordRequired}
	err := ensureAdmin(context.Background(), store, config.BootstrapConfig{}, nil)
	if err == nil || !errors.Is(err, ErrAdminPasswordRequired) || !strings.Contains(err.Error(), "SERVER_MANAGER_BOOTSTRAP_ADMIN_PASSWORD") {
		t.Fatalf("missing password error = %v", err)
	}
}

func TestInitialMigrationDoesNotSeedKnownAdministratorPassword(t *testing.T) {
	path := filepath.Join("..", "..", "db", "migrations", "001_initial_schema.sql")
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	source := strings.ToLower(string(data))
	for _, forbidden := range []string{"crypt('1201'", "crypt('120110'", "insert into app_users"} {
		if strings.Contains(source, forbidden) {
			t.Fatalf("initial migration contains unsafe administrator seed %q", forbidden)
		}
	}
}
