package db

import (
	"io/fs"
	"regexp"
	"strings"
	"testing"
)

func TestCanonicalMigrationSet(t *testing.T) {
	entries, err := fs.ReadDir(Migrations, "migrations")
	if err != nil {
		t.Fatal(err)
	}
	wantMigrations := []string{"001_init.sql", "002_preserve_audit_actor_ids.sql"}
	if len(entries) != len(wantMigrations) {
		t.Fatalf("migration files = %#v, want %v", entries, wantMigrations)
	}
	for index, name := range wantMigrations {
		if entries[index].Name() != name {
			t.Fatalf("migration %d = %q, want %q", index, entries[index].Name(), name)
		}
	}

	data, err := Migrations.ReadFile("migrations/001_init.sql")
	if err != nil {
		t.Fatal(err)
	}
	source := strings.ToLower(string(data))
	if regexp.MustCompile(`create\s+table\s+(if\s+not\s+exists\s+)?firmware_`).MatchString(source) {
		t.Fatal("initial migration recreates a firmware table")
	}
	if regexp.MustCompile(`references\s+firmware_`).MatchString(source) {
		t.Fatal("initial migration retains a firmware-table foreign key")
	}

	auditRetention, err := Migrations.ReadFile("migrations/002_preserve_audit_actor_ids.sql")
	if err != nil {
		t.Fatal(err)
	}
	auditRetentionSource := strings.ToLower(string(auditRetention))
	if !strings.Contains(auditRetentionSource, "drop constraint if exists audit_logs_actor_id_fkey") {
		t.Fatal("audit actor retention migration must remove the conflicting foreign key")
	}
	if regexp.MustCompile(`\b(update|delete\s+from)\s+audit_logs\b`).MatchString(auditRetentionSource) {
		t.Fatal("audit actor retention migration must not rewrite immutable audit rows")
	}

	for _, table := range []string{
		"remotee_schema_migrations",
		"app_users",
		"audit_logs",
		"account_sessions",
		"file_shares",
		"file_share_download_reservations",
		"public_share_unlock_sessions",
		"share_unlock_sessions",
		"docker_stacks",
		"file_index",
	} {
		needle := "create table if not exists " + table
		if !strings.Contains(source, needle) {
			t.Fatalf("initial migration is missing table %s", table)
		}
	}
}
