package config

import (
	"net/url"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"
)

func TestDatabaseURLUsesStandardEscaping(t *testing.T) {
	cfg := DatabaseConfig{
		Host:     "2001:db8::1",
		Port:     5432,
		Name:     "server manager",
		User:     "user@example.com",
		Password: "p@ss:/?#word",
		SSLMode:  "require",
	}
	parsed, err := url.Parse(cfg.URL())
	if err != nil {
		t.Fatalf("parse URL: %v", err)
	}
	if parsed.Host != "[2001:db8::1]:5432" {
		t.Fatalf("unexpected host: %q", parsed.Host)
	}
	if parsed.Path != "/server manager" {
		t.Fatalf("unexpected path: %q", parsed.Path)
	}
	if parsed.Query().Get("sslmode") != "require" {
		t.Fatalf("missing sslmode: %q", parsed.RawQuery)
	}
	password, ok := parsed.User.Password()
	if !ok || parsed.User.Username() != cfg.User || password != cfg.Password {
		t.Fatalf("userinfo did not round-trip")
	}
}

func TestLoadAppliesEnvironmentOverrides(t *testing.T) {
	directory := t.TempDir()
	configPath := filepath.Join(directory, "app_config.json")
	data := `{
  "server":{"listenPort":80,"sessionLifetimeSeconds":3600},
  "database":{"host":"postgres","port":5432,"name":"db","user":"user","password":"file-password"},
  "files":{"root":"/tmp/files","maxUploadBytes":1024},
  "docker":{"socket":"/var/run/docker.sock","readOnly":true},
  "security":{"reauthenticationWindowSeconds":300,"secretKey":"0123456789abcdef"}
}`
	if err := os.WriteFile(configPath, []byte(data), 0o600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("APP_CONFIG_FILE", configPath)
	t.Setenv("SERVER_MANAGER_LISTEN_PORT", "9090")
	t.Setenv("SERVER_MANAGER_MAX_HEADER_BYTES", "32768")
	t.Setenv("SERVER_MANAGER_MAX_REQUEST_BODY_BYTES", "8388608")
	t.Setenv("SERVER_MANAGER_DATABASE_PASSWORD", "environment-password")
	t.Setenv("SERVER_MANAGER_SECURITY_SECRET", "environment-secret-value")
	t.Setenv("SERVER_MANAGER_BOOTSTRAP_ADMIN_USERNAME", "first-admin")
	t.Setenv("SERVER_MANAGER_BOOTSTRAP_ADMIN_DISPLAY_NAME", "First Administrator")
	t.Setenv("SERVER_MANAGER_BOOTSTRAP_ADMIN_PASSWORD", "strong-bootstrap-password")
	t.Setenv("SERVER_MANAGER_SECURE_COOKIES", "true")
	t.Setenv("SERVER_MANAGER_METRICS_TOKEN", strings.Repeat("m", 32))
	t.Setenv("SERVER_MANAGER_OFFICE_PREVIEW_BINARY", "/runtime/libreoffice")
	t.Setenv("SERVER_MANAGER_OFFICE_PREVIEW_URL", "http://office-preview:8081")
	t.Setenv("SERVER_MANAGER_OFFICE_PREVIEW_TOKEN", strings.Repeat("o", 32))
	t.Setenv("SERVER_MANAGER_OFFICE_PREVIEW_MAX_BYTES", "1048576")
	t.Setenv("SERVER_MANAGER_OFFICE_PREVIEW_MAX_OUTPUT_BYTES", "2097152")
	t.Setenv("SERVER_MANAGER_OFFICE_PREVIEW_TIMEOUT_SECONDS", "45")
	t.Setenv("SERVER_MANAGER_OFFICE_PREVIEW_CONCURRENCY", "2")
	t.Setenv("SERVER_MANAGER_OFFICE_PREVIEW_CACHE_RETENTION_HOURS", "24")
	t.Setenv("SERVER_MANAGER_DOCKER_STACK_ROOT", "/runtime/stacks")
	t.Setenv("SERVER_MANAGER_DOCKER_STACK_SECRET_KEY", "stack-secret-value")
	t.Setenv("SERVER_MANAGER_DOCKER_COMPOSE_IMPORT_ROOTS", "/runtime/apps,/runtime/workspace")

	cfg, err := Load()
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if cfg.Server.ListenPort != 9090 || cfg.Server.HeaderLimit() != 32768 || cfg.Server.RequestBodyLimit(cfg.Files) != 8388608 || cfg.Database.Password != "environment-password" {
		t.Fatalf("environment overrides not applied: %+v", cfg)
	}
	if cfg.Security.SecretKey != "environment-secret-value" || !cfg.Security.SecureCookies || cfg.Observability.MetricsToken != strings.Repeat("m", 32) {
		t.Fatalf("security/observability settings not overridden: security=%+v observability=%+v", cfg.Security, cfg.Observability)
	}
	if cfg.Bootstrap.AdminUsername != "first-admin" || cfg.Bootstrap.AdminDisplayName != "First Administrator" || cfg.Bootstrap.AdminPassword != "strong-bootstrap-password" {
		t.Fatalf("bootstrap settings not overridden: %+v", cfg.Bootstrap)
	}
	if cfg.Files.OfficePreviewBinary != "/runtime/libreoffice" || cfg.Files.OfficePreviewServiceURL != "http://office-preview:8081" ||
		cfg.Files.OfficePreviewServiceToken != strings.Repeat("o", 32) || cfg.Files.OfficePreviewInputLimit() != 1048576 ||
		cfg.Files.OfficePreviewOutputLimit() != 2097152 || cfg.Files.OfficePreviewTimeout() != 45*time.Second ||
		cfg.Files.OfficePreviewWorkers() != 2 || cfg.Files.OfficePreviewCacheRetention() != 24*time.Hour {
		t.Fatalf("Office preview overrides not applied: %+v", cfg.Files)
	}
	if cfg.Docker.StackRoot != "/runtime/stacks" || cfg.Docker.StackSecretKey != "stack-secret-value" ||
		!reflect.DeepEqual(cfg.Docker.ComposeImportRoots, []string{"/runtime/apps", "/runtime/workspace"}) {
		t.Fatalf("docker stack overrides not applied: %+v", cfg.Docker)
	}
	if !strings.HasSuffix(cfg.UI.Root, string(filepath.Separator)+"ui") {
		t.Fatalf("unexpected UI root: %q", cfg.UI.Root)
	}
}

func TestLoadRejectsInvalidEnvironmentValue(t *testing.T) {
	directory := t.TempDir()
	configPath := filepath.Join(directory, "app_config.json")
	data := `{"server":{"listenPort":80,"sessionLifetimeSeconds":1},"database":{"host":"h","port":5432,"name":"n","user":"u","password":"p"},"files":{"root":"/tmp","maxUploadBytes":1},"docker":{"socket":"/tmp/docker.sock","readOnly":true},"security":{"reauthenticationWindowSeconds":1,"secretKey":"0123456789abcdef"}}`
	if err := os.WriteFile(configPath, []byte(data), 0o600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("APP_CONFIG_FILE", configPath)
	t.Setenv("SERVER_MANAGER_OFFICE_PREVIEW_CONCURRENCY", "not-an-integer")
	if _, err := Load(); err == nil {
		t.Fatal("expected invalid integer override to fail")
	}
}

func TestOfficePreviewDefaults(t *testing.T) {
	cfg := FilesConfig{}
	if cfg.OfficePreviewInputLimit() != 64<<20 || cfg.OfficePreviewOutputLimit() != 128<<20 ||
		cfg.OfficePreviewTimeout() != 2*time.Minute || cfg.OfficePreviewWorkers() != 1 ||
		cfg.OfficePreviewCacheRetention() != 7*24*time.Hour {
		t.Fatalf("unexpected Office preview defaults: %+v", cfg)
	}
}

func TestOfficePreviewServiceValidation(t *testing.T) {
	base := Config{
		Server:   ServerConfig{ListenPort: 80, SessionLifetimeSeconds: 3600},
		Database: DatabaseConfig{Host: "postgres", Port: 5432, Name: "db", User: "user", Password: strings.Repeat("d", 16)},
		Files: FilesConfig{
			Root: "/tmp/files", MaxUploadBytes: 1024,
			OfficePreviewServiceURL: "http://office-preview:8081", OfficePreviewServiceToken: strings.Repeat("o", 32),
		},
		Docker:   DockerConfig{Socket: "/var/run/docker.sock"},
		Security: SecurityConfig{ReauthenticationWindowSeconds: 300, SecretKey: "0123456789abcdef"},
	}
	if err := base.Validate("/tmp/config/app_config.json"); err != nil {
		t.Fatalf("valid Office preview service rejected: %v", err)
	}
	base.Files.OfficePreviewServiceURL = "http://user:password@office-preview:8081?token=leak"
	base.Files.OfficePreviewServiceToken = "short"
	if err := base.Validate("/tmp/config/app_config.json"); err == nil ||
		!strings.Contains(err.Error(), "officePreviewServiceUrl") || !strings.Contains(err.Error(), "officePreviewServiceToken") {
		t.Fatalf("unsafe Office preview service error = %v", err)
	}
}

func TestServerRequestLimitsDefaults(t *testing.T) {
	server := ServerConfig{}
	files := FilesConfig{MaxUploadBytes: 256 << 20}
	if server.HeaderLimit() != 64<<10 || server.RequestBodyLimit(files) != 288<<20 {
		t.Fatalf("limits header=%d body=%d", server.HeaderLimit(), server.RequestBodyLimit(files))
	}
}

func TestProductionSecurityValidationRejectsWeakDefaults(t *testing.T) {
	cfg := Config{
		Server:   ServerConfig{ListenPort: 80, SessionLifetimeSeconds: 3600},
		Database: DatabaseConfig{Host: "postgres", Port: 5432, Name: "db", User: "user", Password: "120110"},
		Files:    FilesConfig{Root: "/tmp/files", MaxUploadBytes: 1024},
		Docker:   DockerConfig{Socket: "/var/run/docker.sock"},
		Security: SecurityConfig{
			ReauthenticationWindowSeconds: 300, SecretKey: "server-manager-security-change-me",
			RequireSecureSecrets: true, SecureCookies: false,
		},
		Observability: ObservabilityConfig{MetricsToken: strings.Join([]string{"change", "this", "to", "an", "independent", "random", "metrics", "token"}, "-")},
	}
	if err := cfg.Validate("/tmp/config/app_config.json"); err == nil ||
		!strings.Contains(err.Error(), "database.password is too weak") ||
		!strings.Contains(err.Error(), "security.secretKey is too weak") ||
		!strings.Contains(err.Error(), "secureCookies must be enabled") ||
		!strings.Contains(err.Error(), "observability.metricsToken is too weak") {
		t.Fatalf("weak production config error = %v", err)
	}
}

func TestProductionSecurityValidationAcceptsStrongSecrets(t *testing.T) {
	cfg := Config{
		Server:   ServerConfig{ListenPort: 80, SessionLifetimeSeconds: 3600},
		Database: DatabaseConfig{Host: "postgres", Port: 5432, Name: "db", User: "user", Password: strings.Repeat("safe", 4)},
		Files:    FilesConfig{Root: "/tmp/files", MaxUploadBytes: 1024},
		Docker:   DockerConfig{Socket: "/var/run/docker.sock"},
		Security: SecurityConfig{
			ReauthenticationWindowSeconds: 300, SecretKey: strings.Repeat("a1", 16),
			RequireSecureSecrets: true, SecureCookies: true,
		},
		Observability: ObservabilityConfig{MetricsToken: strings.Repeat("m1", 16)},
	}
	if err := cfg.Validate("/tmp/config/app_config.json"); err != nil {
		t.Fatalf("strong production config rejected: %v", err)
	}
}

func TestBootstrapDefaultsAndValidation(t *testing.T) {
	cfg := Config{
		Server:   ServerConfig{ListenPort: 80, SessionLifetimeSeconds: 3600},
		Database: DatabaseConfig{Host: "postgres", Port: 5432, Name: "db", User: "user", Password: "database-password"},
		Files:    FilesConfig{Root: "/tmp/files", MaxUploadBytes: 1024},
		Docker:   DockerConfig{Socket: "/var/run/docker.sock"},
		Security: SecurityConfig{ReauthenticationWindowSeconds: 300, SecretKey: "0123456789abcdef"},
	}
	if err := cfg.Validate("/tmp/config/app_config.json"); err != nil {
		t.Fatalf("empty optional bootstrap config rejected: %v", err)
	}
	if cfg.Bootstrap.AdminUsername != "admin" || cfg.Bootstrap.AdminDisplayName != "Administrator" {
		t.Fatalf("bootstrap defaults = %+v", cfg.Bootstrap)
	}
	cfg.Bootstrap.AdminPassword = "1201"
	if err := cfg.Validate("/tmp/config/app_config.json"); err == nil || !strings.Contains(err.Error(), "bootstrap.adminPassword") {
		t.Fatalf("weak bootstrap password error = %v", err)
	}
}

func TestConfigRequiresDatabasePassword(t *testing.T) {
	cfg := Config{
		Server:   ServerConfig{ListenPort: 80, SessionLifetimeSeconds: 3600},
		Database: DatabaseConfig{Host: "postgres", Port: 5432, Name: "db", User: "user"},
		Files:    FilesConfig{Root: "/tmp/files", MaxUploadBytes: 1024},
		Docker:   DockerConfig{Socket: "/var/run/docker.sock"},
		Security: SecurityConfig{ReauthenticationWindowSeconds: 300, SecretKey: "0123456789abcdef"},
	}
	if err := cfg.Validate("/tmp/config/app_config.json"); err == nil || !strings.Contains(err.Error(), "database.password is required") {
		t.Fatalf("missing database password error = %v", err)
	}
}

func TestDockerEndpointPrefersConfiguredHost(t *testing.T) {
	cfg := DockerConfig{Socket: "/var/run/docker.sock", Host: "tcp://docker-proxy:2375"}
	if cfg.Endpoint() != "tcp://docker-proxy:2375" {
		t.Fatalf("endpoint = %q", cfg.Endpoint())
	}
	cfg.Host = ""
	if cfg.Endpoint() != "unix:///var/run/docker.sock" {
		t.Fatalf("Unix endpoint = %q", cfg.Endpoint())
	}
}
