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
	if len(entries) != 1 || entries[0].Name() != "001_init.sql" {
		t.Fatalf("migration files = %#v, want only 001_init.sql", entries)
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
