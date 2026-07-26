package db

import "embed"

// Migrations is the canonical Remotee PostgreSQL schema used by both the
// postgres bootstrap mount and the application migrator.
//
//go:embed migrations/*.sql
var Migrations embed.FS
