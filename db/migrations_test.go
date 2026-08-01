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
	wantMigrations := []string{"001_init.sql", "002_preserve_audit_actor_ids.sql", "003_docker_stack_deployments.sql", "004_docker_stack_deployment_queue.sql", "005_stack_automation.sql", "006_stack_developer_platform.sql", "007_stack_scale_out.sql", "008_external_ecosystem.sql", "009_backup_restore.sql", "010_restore_drills.sql", "011_notification_routing.sql", "012_notification_rules.sql"}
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

	deploymentHistory, err := Migrations.ReadFile("migrations/003_docker_stack_deployments.sql")
	if err != nil {
		t.Fatal(err)
	}
	deploymentHistorySource := strings.ToLower(string(deploymentHistory))
	if !strings.Contains(deploymentHistorySource, "create table if not exists docker_stack_deployments") {
		t.Fatal("deployment history migration must create docker_stack_deployments")
	}
	if strings.Contains(deploymentHistorySource, "alter table docker_stack_versions") {
		t.Fatal("deployment history migration must not rewrite stack version storage")
	}
	deploymentQueue, err := Migrations.ReadFile("migrations/004_docker_stack_deployment_queue.sql")
	if err != nil {
		t.Fatal(err)
	}
	deploymentQueueSource := strings.ToLower(string(deploymentQueue))
	for _, required := range []string{"alter table docker_stack_deployments", "create table if not exists event_outbox", "idempotency_key", "cancel_requested_at", "status in ('queued', 'running', 'succeeded', 'failed', 'cancelled')"} {
		if !strings.Contains(deploymentQueueSource, required) {
			t.Fatalf("deployment queue migration is missing %q", required)
		}
	}

	automation, err := Migrations.ReadFile("migrations/005_stack_automation.sql")
	if err != nil {
		t.Fatal(err)
	}
	automationSource := strings.ToLower(string(automation))
	for _, required := range []string{
		"create table if not exists docker_stack_sources",
		"create table if not exists webhook_subscriptions",
		"create table if not exists webhook_deliveries",
		"create table if not exists stack_health_policies",
		"create table if not exists stack_health_incidents",
		"create table if not exists resource_backup_schedules",
		"create table if not exists resource_backup_runs",
	} {
		if !strings.Contains(automationSource, required) {
			t.Fatalf("stack automation migration is missing %q", required)
		}
	}

	developerPlatform, err := Migrations.ReadFile("migrations/006_stack_developer_platform.sql")
	if err != nil {
		t.Fatal(err)
	}
	developerPlatformSource := strings.ToLower(string(developerPlatform))
	for _, required := range []string{
		"create table if not exists source_build_runs",
		"create table if not exists scheduled_container_tasks",
		"create table if not exists scheduled_container_task_runs",
		"create table if not exists stack_routes",
		"create table if not exists stack_edge_proxy_state",
		"catalog_slug",
		"registry_password_cipher",
		"service_name",
		"scheduled_container_task_runs_active_idx",
		"source_build_runs_idempotency_idx",
	} {
		if !strings.Contains(developerPlatformSource, required) {
			t.Fatalf("developer platform migration is missing %q", required)
		}
	}

	scaleOut, err := Migrations.ReadFile("migrations/007_stack_scale_out.sql")
	if err != nil {
		t.Fatal(err)
	}
	scaleOutSource := strings.ToLower(string(scaleOut))
	for _, required := range []string{
		"create table if not exists managed_projects",
		"create table if not exists project_members",
		"create table if not exists managed_environments",
		"create table if not exists managed_servers",
		"create table if not exists stack_preview_policies",
		"create table if not exists stack_preview_environments",
		"create table if not exists terminal_capabilities",
		"create table if not exists terminal_sessions",
		"docker_stacks_environment_project_fk",
		"stack_preview_environments_active_port_idx",
		"terminal_capabilities_expiry_idx",
	} {
		if !strings.Contains(scaleOutSource, required) {
			t.Fatalf("scale-out migration is missing %q", required)
		}
	}

	externalEcosystem, err := Migrations.ReadFile("migrations/008_external_ecosystem.sql")
	if err != nil {
		t.Fatal(err)
	}
	externalSource := strings.ToLower(string(externalEcosystem))
	for _, required := range []string{
		"create table if not exists api_token_project_scopes",
		"create table if not exists api_token_stack_scopes",
		"create table if not exists external_api_requests",
		"create table if not exists integration_profiles",
		"create table if not exists integration_connection_states",
		"idempotency_namespace",
		"docker_stack_deployments_external_idempotency_idx",
		"api_version varchar(16) not null default 'v1'",
		"provider_kind in ('github','gitlab','registry','s3')",
		"git_profile_id",
		"registry_profile_id",
		"storage_profile_id",
	} {
		if !strings.Contains(externalSource, required) {
			t.Fatalf("external ecosystem migration is missing %q", required)
		}
	}

	restore, err := Migrations.ReadFile("migrations/009_backup_restore.sql")
	if err != nil {
		t.Fatal(err)
	}
	restoreSource := strings.ToLower(string(restore))
	for _, required := range []string{
		"create table if not exists resource_restore_runs",
		"backup_run_id",
		"expected_checksum_sha256",
		"actual_checksum_sha256",
		"status in ('queued','running','succeeded','failed')",
		"resource_restore_runs_one_active_target_idx",
	} {
		if !strings.Contains(restoreSource, required) {
			t.Fatalf("backup restore migration is missing %q", required)
		}
	}

	drills, err := Migrations.ReadFile("migrations/010_restore_drills.sql")
	if err != nil {
		t.Fatal(err)
	}
	drillSource := strings.ToLower(string(drills))
	for _, required := range []string{
		"create table if not exists resource_restore_drill_policies",
		"interval_minutes between 60 and 525600",
		"resource_restore_drill_policies_due_idx",
		"resource_restore_runs_one_active_schedule_idx",
	} {
		if !strings.Contains(drillSource, required) {
			t.Fatalf("restore drill migration is missing %q", required)
		}
	}

	notifications, err := Migrations.ReadFile("migrations/011_notification_routing.sql")
	if err != nil {
		t.Fatal(err)
	}
	notificationSource := strings.ToLower(string(notifications))
	for _, required := range []string{
		"create table if not exists notification_routes",
		"create table if not exists notification_deliveries",
		"provider_kind in ('github','gitlab','registry','s3','slack','telegram','smtp')",
		"notification_deliveries_pending_idx",
		"unique(route_id,outbox_event_id)",
	} {
		if !strings.Contains(notificationSource, required) {
			t.Fatalf("notification routing migration is missing %q", required)
		}
	}

	notificationRules, err := Migrations.ReadFile("migrations/012_notification_rules.sql")
	if err != nil {
		t.Fatal(err)
	}
	notificationRuleSource := strings.ToLower(string(notificationRules))
	for _, required := range []string{
		"status in ('pending','sending','succeeded','failed','dead','suppressed')",
		"add column if not exists severity",
		"add column if not exists dedupe_key",
		"add column if not exists suppressed_reason",
		"notification_deliveries_dedupe_idx",
	} {
		if !strings.Contains(notificationRuleSource, required) {
			t.Fatalf("notification rule migration is missing %q", required)
		}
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
