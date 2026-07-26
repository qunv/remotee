package config

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

const defaultConfigPath = "config/app_config.json"

type Config struct {
	SourcePath    string              `json:"-"`
	Server        ServerConfig        `json:"server"`
	Database      DatabaseConfig      `json:"database"`
	Files         FilesConfig         `json:"files"`
	Docker        DockerConfig        `json:"docker"`
	Security      SecurityConfig      `json:"security"`
	Bootstrap     BootstrapConfig     `json:"bootstrap,omitempty"`
	Observability ObservabilityConfig `json:"observability,omitempty"`
	UI            UIConfig            `json:"ui,omitempty"`
}

type ServerConfig struct {
	ListenPort               int   `json:"listenPort"`
	SessionLifetimeSeconds   int   `json:"sessionLifetimeSeconds"`
	ReadHeaderTimeoutSeconds int   `json:"readHeaderTimeoutSeconds,omitempty"`
	ReadTimeoutSeconds       int   `json:"readTimeoutSeconds,omitempty"`
	WriteTimeoutSeconds      int   `json:"writeTimeoutSeconds,omitempty"`
	IdleTimeoutSeconds       int   `json:"idleTimeoutSeconds,omitempty"`
	ShutdownTimeoutSeconds   int   `json:"shutdownTimeoutSeconds,omitempty"`
	MaxHeaderBytes           int   `json:"maxHeaderBytes,omitempty"`
	MaxRequestBodyBytes      int64 `json:"maxRequestBodyBytes,omitempty"`
}

func (c ServerConfig) Address() string { return fmt.Sprintf(":%d", c.ListenPort) }
func (c ServerConfig) SessionLifetime() time.Duration {
	return time.Duration(c.SessionLifetimeSeconds) * time.Second
}
func (c ServerConfig) ReadHeaderTimeout() time.Duration {
	return durationOr(c.ReadHeaderTimeoutSeconds, 10*time.Second)
}
func (c ServerConfig) ReadTimeout() time.Duration {
	return durationOr(c.ReadTimeoutSeconds, 30*time.Second)
}
func (c ServerConfig) WriteTimeout() time.Duration { return durationOr(c.WriteTimeoutSeconds, 0) }
func (c ServerConfig) IdleTimeout() time.Duration {
	return durationOr(c.IdleTimeoutSeconds, 60*time.Second)
}
func (c ServerConfig) ShutdownTimeout() time.Duration {
	return durationOr(c.ShutdownTimeoutSeconds, 15*time.Second)
}
func (c ServerConfig) HeaderLimit() int {
	if c.MaxHeaderBytes <= 0 {
		return 64 << 10
	}
	return c.MaxHeaderBytes
}
func (c ServerConfig) RequestBodyLimit(files FilesConfig) int64 {
	if c.MaxRequestBodyBytes > 0 {
		return c.MaxRequestBodyBytes
	}
	const multipartOverhead = int64(32 << 20)
	if files.MaxUploadBytes <= 0 {
		return 320 << 20
	}
	if files.MaxUploadBytes > math.MaxInt64-multipartOverhead {
		return math.MaxInt64
	}
	return files.MaxUploadBytes + multipartOverhead
}

func durationOr(seconds int, fallback time.Duration) time.Duration {
	if seconds <= 0 {
		return fallback
	}
	return time.Duration(seconds) * time.Second
}

type DatabaseConfig struct {
	Host           string `json:"host"`
	Port           int    `json:"port"`
	Name           string `json:"name"`
	User           string `json:"user"`
	Password       string `json:"password"`
	SSLMode        string `json:"sslMode,omitempty"`
	MaxConnections int32  `json:"maxConnections,omitempty"`
	MinConnections int32  `json:"minConnections,omitempty"`
}

func (c DatabaseConfig) URL() string {
	sslMode := c.SSLMode
	if sslMode == "" {
		sslMode = "disable"
	}
	value := &url.URL{
		Scheme: "postgres",
		User:   url.UserPassword(c.User, c.Password),
		Host:   net.JoinHostPort(c.Host, strconv.Itoa(c.Port)),
		Path:   "/" + c.Name,
	}
	query := value.Query()
	query.Set("sslmode", sslMode)
	value.RawQuery = query.Encode()
	return value.String()
}

type FilesConfig struct {
	Root                             string   `json:"root"`
	RemovableRoots                   []string `json:"removableRoots"`
	MaxUploadBytes                   int64    `json:"maxUploadBytes"`
	IndexRefreshSeconds              int      `json:"indexRefreshSeconds"`
	IndexBatchSize                   int      `json:"indexBatchSize"`
	IndexIgnoredNames                []string `json:"indexIgnoredNames"`
	OfficePreviewBinary              string   `json:"officePreviewBinary,omitempty"`
	OfficePreviewServiceURL          string   `json:"officePreviewServiceUrl,omitempty"`
	OfficePreviewServiceToken        string   `json:"officePreviewServiceToken,omitempty"`
	OfficePreviewMaxBytes            int64    `json:"officePreviewMaxBytes,omitempty"`
	OfficePreviewMaxOutputBytes      int64    `json:"officePreviewMaxOutputBytes,omitempty"`
	OfficePreviewTimeoutSeconds      int      `json:"officePreviewTimeoutSeconds,omitempty"`
	OfficePreviewConcurrency         int      `json:"officePreviewConcurrency,omitempty"`
	OfficePreviewCacheRetentionHours int      `json:"officePreviewCacheRetentionHours,omitempty"`
}

func (c FilesConfig) IndexRefreshInterval() time.Duration {
	if c.IndexRefreshSeconds <= 0 {
		return 6 * time.Hour
	}
	return time.Duration(c.IndexRefreshSeconds) * time.Second
}

func (c FilesConfig) OfficePreviewInputLimit() int64 {
	if c.OfficePreviewMaxBytes <= 0 {
		return 64 << 20
	}
	return c.OfficePreviewMaxBytes
}

func (c FilesConfig) OfficePreviewOutputLimit() int64 {
	if c.OfficePreviewMaxOutputBytes <= 0 {
		return 128 << 20
	}
	return c.OfficePreviewMaxOutputBytes
}

func (c FilesConfig) OfficePreviewTimeout() time.Duration {
	return durationOr(c.OfficePreviewTimeoutSeconds, 2*time.Minute)
}

func (c FilesConfig) OfficePreviewWorkers() int {
	if c.OfficePreviewConcurrency <= 0 {
		return 1
	}
	return c.OfficePreviewConcurrency
}

func (c FilesConfig) OfficePreviewCacheRetention() time.Duration {
	if c.OfficePreviewCacheRetentionHours <= 0 {
		return 7 * 24 * time.Hour
	}
	return time.Duration(c.OfficePreviewCacheRetentionHours) * time.Hour
}

type DockerConfig struct {
	Socket                string   `json:"socket"`
	Host                  string   `json:"host,omitempty"`
	ReadOnly              bool     `json:"readOnly"`
	StackRoot             string   `json:"stackRoot"`
	ComposeImportRoots    []string `json:"composeImportRoots"`
	StackSecretKey        string   `json:"stackSecretKey,omitempty"`
	RequestTimeoutSeconds int      `json:"requestTimeoutSeconds,omitempty"`
}

func (c DockerConfig) RequestTimeout() time.Duration {
	return durationOr(c.RequestTimeoutSeconds, 30*time.Second)
}

func (c DockerConfig) Endpoint() string {
	if value := strings.TrimSpace(c.Host); value != "" {
		return value
	}
	value := strings.TrimSpace(c.Socket)
	if strings.Contains(value, "://") {
		return value
	}
	return "unix://" + value
}

type SecurityConfig struct {
	ReauthenticationWindowSeconds int    `json:"reauthenticationWindowSeconds"`
	SecretKey                     string `json:"secretKey"`
	TrustProxyHeaders             bool   `json:"trustProxyHeaders,omitempty"`
	SecureCookies                 bool   `json:"secureCookies,omitempty"`
	RequireSecureSecrets          bool   `json:"requireSecureSecrets,omitempty"`
}

type BootstrapConfig struct {
	AdminUsername    string `json:"adminUsername,omitempty"`
	AdminDisplayName string `json:"adminDisplayName,omitempty"`
	AdminPassword    string `json:"adminPassword,omitempty"`
}

func (c BootstrapConfig) Normalized() BootstrapConfig {
	c.AdminUsername = strings.TrimSpace(c.AdminUsername)
	c.AdminDisplayName = strings.TrimSpace(c.AdminDisplayName)
	if c.AdminUsername == "" {
		c.AdminUsername = "admin"
	}
	if c.AdminDisplayName == "" {
		c.AdminDisplayName = "Administrator"
	}
	return c
}

type ObservabilityConfig struct {
	MetricsToken string `json:"metricsToken,omitempty"`
}

func (c SecurityConfig) ReauthenticationWindow() time.Duration {
	if c.ReauthenticationWindowSeconds <= 0 {
		return 5 * time.Minute
	}
	return time.Duration(c.ReauthenticationWindowSeconds) * time.Second
}

type UIConfig struct {
	Root string `json:"root,omitempty"`
}

func Load() (Config, error) {
	path := os.Getenv("APP_CONFIG_FILE")
	if path == "" {
		path = defaultConfigPath
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return Config{}, fmt.Errorf("read config %q: %w", path, err)
	}
	var cfg Config
	decoder := json.NewDecoder(strings.NewReader(string(data)))
	if err := decoder.Decode(&cfg); err != nil {
		return Config{}, fmt.Errorf("decode config %q: %w", path, err)
	}
	cfg.SourcePath = path
	if err := applyEnvironment(&cfg); err != nil {
		return Config{}, err
	}
	if err := cfg.Validate(path); err != nil {
		return Config{}, err
	}
	return cfg, nil
}

func applyEnvironment(cfg *Config) error {
	var problems []error
	setString := func(name string, target *string) {
		if value, ok := os.LookupEnv(name); ok {
			*target = value
		}
	}
	setInt := func(name string, target *int) {
		value, ok := os.LookupEnv(name)
		if !ok {
			return
		}
		parsed, err := strconv.Atoi(value)
		if err != nil {
			problems = append(problems, fmt.Errorf("%s must be an integer: %w", name, err))
			return
		}
		*target = parsed
	}
	setInt64 := func(name string, target *int64) {
		value, ok := os.LookupEnv(name)
		if !ok {
			return
		}
		parsed, err := strconv.ParseInt(value, 10, 64)
		if err != nil {
			problems = append(problems, fmt.Errorf("%s must be an integer: %w", name, err))
			return
		}
		*target = parsed
	}
	setBool := func(name string, target *bool) {
		value, ok := os.LookupEnv(name)
		if !ok {
			return
		}
		parsed, err := strconv.ParseBool(value)
		if err != nil {
			problems = append(problems, fmt.Errorf("%s must be a boolean: %w", name, err))
			return
		}
		*target = parsed
	}

	setInt("SERVER_MANAGER_LISTEN_PORT", &cfg.Server.ListenPort)
	setInt("SERVER_MANAGER_SESSION_LIFETIME_SECONDS", &cfg.Server.SessionLifetimeSeconds)
	setInt("SERVER_MANAGER_MAX_HEADER_BYTES", &cfg.Server.MaxHeaderBytes)
	setInt64("SERVER_MANAGER_MAX_REQUEST_BODY_BYTES", &cfg.Server.MaxRequestBodyBytes)
	setString("SERVER_MANAGER_DATABASE_HOST", &cfg.Database.Host)
	setInt("SERVER_MANAGER_DATABASE_PORT", &cfg.Database.Port)
	setString("SERVER_MANAGER_DATABASE_NAME", &cfg.Database.Name)
	setString("SERVER_MANAGER_DATABASE_USER", &cfg.Database.User)
	setString("SERVER_MANAGER_DATABASE_PASSWORD", &cfg.Database.Password)
	setString("SERVER_MANAGER_DATABASE_SSL_MODE", &cfg.Database.SSLMode)
	setString("SERVER_MANAGER_SECURITY_SECRET", &cfg.Security.SecretKey)
	setString("SERVER_MANAGER_BOOTSTRAP_ADMIN_USERNAME", &cfg.Bootstrap.AdminUsername)
	setString("SERVER_MANAGER_BOOTSTRAP_ADMIN_DISPLAY_NAME", &cfg.Bootstrap.AdminDisplayName)
	setString("SERVER_MANAGER_BOOTSTRAP_ADMIN_PASSWORD", &cfg.Bootstrap.AdminPassword)
	setBool("SERVER_MANAGER_SECURE_COOKIES", &cfg.Security.SecureCookies)
	setBool("SERVER_MANAGER_REQUIRE_SECURE_SECRETS", &cfg.Security.RequireSecureSecrets)
	setString("SERVER_MANAGER_METRICS_TOKEN", &cfg.Observability.MetricsToken)
	setString("SERVER_MANAGER_OFFICE_PREVIEW_BINARY", &cfg.Files.OfficePreviewBinary)
	setString("SERVER_MANAGER_OFFICE_PREVIEW_URL", &cfg.Files.OfficePreviewServiceURL)
	setString("SERVER_MANAGER_OFFICE_PREVIEW_TOKEN", &cfg.Files.OfficePreviewServiceToken)
	setInt64("SERVER_MANAGER_OFFICE_PREVIEW_MAX_BYTES", &cfg.Files.OfficePreviewMaxBytes)
	setInt64("SERVER_MANAGER_OFFICE_PREVIEW_MAX_OUTPUT_BYTES", &cfg.Files.OfficePreviewMaxOutputBytes)
	setInt("SERVER_MANAGER_OFFICE_PREVIEW_TIMEOUT_SECONDS", &cfg.Files.OfficePreviewTimeoutSeconds)
	setInt("SERVER_MANAGER_OFFICE_PREVIEW_CONCURRENCY", &cfg.Files.OfficePreviewConcurrency)
	setInt("SERVER_MANAGER_OFFICE_PREVIEW_CACHE_RETENTION_HOURS", &cfg.Files.OfficePreviewCacheRetentionHours)
	setBool("SERVER_MANAGER_DOCKER_READ_ONLY", &cfg.Docker.ReadOnly)
	setString("SERVER_MANAGER_DOCKER_HOST", &cfg.Docker.Host)
	setString("SERVER_MANAGER_DOCKER_STACK_ROOT", &cfg.Docker.StackRoot)
	setString("SERVER_MANAGER_DOCKER_STACK_SECRET_KEY", &cfg.Docker.StackSecretKey)
	if value, ok := os.LookupEnv("SERVER_MANAGER_DOCKER_COMPOSE_IMPORT_ROOTS"); ok {
		cfg.Docker.ComposeImportRoots = cfg.Docker.ComposeImportRoots[:0]
		for _, root := range strings.Split(value, ",") {
			if root = strings.TrimSpace(root); root != "" {
				cfg.Docker.ComposeImportRoots = append(cfg.Docker.ComposeImportRoots, root)
			}
		}
	}
	setString("REMOTEE_UI_ROOT", &cfg.UI.Root)
	return errors.Join(problems...)
}

func validBootstrapUsername(value string) bool {
	if len(value) < 3 || len(value) > 32 {
		return false
	}
	for _, character := range value {
		if (character >= 'a' && character <= 'z') || (character >= 'A' && character <= 'Z') ||
			(character >= '0' && character <= '9') || character == '_' || character == '.' || character == '-' {
			continue
		}
		return false
	}
	return true
}

func weakBootstrapPassword(value string) bool {
	if len([]rune(value)) < 12 {
		return true
	}
	normalized := strings.ToLower(strings.TrimSpace(value))
	known := map[string]struct{}{
		"1201": {}, "120110": {}, "password": {}, "password123": {}, "changeme": {}, "change-me": {},
		"admin": {}, "admin123": {}, "administrator": {},
	}
	_, exists := known[normalized]
	return exists
}

func (c *Config) Validate(configPath string) error {
	var problems []error
	if c.Server.ListenPort < 1 || c.Server.ListenPort > 65535 {
		problems = append(problems, fmt.Errorf("server.listenPort must be 1..65535"))
	}
	if c.Server.SessionLifetimeSeconds <= 0 {
		problems = append(problems, fmt.Errorf("server.sessionLifetimeSeconds must be positive"))
	}
	if c.Server.MaxHeaderBytes != 0 && (c.Server.MaxHeaderBytes < 8<<10 || c.Server.MaxHeaderBytes > 1<<20) {
		problems = append(problems, fmt.Errorf("server.maxHeaderBytes must be 8192..1048576 when set"))
	}
	if c.Server.MaxRequestBodyBytes != 0 && c.Server.MaxRequestBodyBytes < 1<<20 {
		problems = append(problems, fmt.Errorf("server.maxRequestBodyBytes must be at least 1048576 when set"))
	}
	if strings.TrimSpace(c.Database.Host) == "" {
		problems = append(problems, fmt.Errorf("database.host is required"))
	}
	if c.Database.Port < 1 || c.Database.Port > 65535 {
		problems = append(problems, fmt.Errorf("database.port must be 1..65535"))
	}
	if strings.TrimSpace(c.Database.Name) == "" {
		problems = append(problems, fmt.Errorf("database.name is required"))
	}
	if strings.TrimSpace(c.Database.User) == "" {
		problems = append(problems, fmt.Errorf("database.user is required"))
	}
	if c.Database.Password == "" {
		problems = append(problems, fmt.Errorf("database.password is required"))
	}
	if strings.TrimSpace(c.Files.Root) == "" {
		problems = append(problems, fmt.Errorf("files.root is required"))
	}
	if c.Files.MaxUploadBytes <= 0 {
		problems = append(problems, fmt.Errorf("files.maxUploadBytes must be positive"))
	}
	if c.Files.OfficePreviewMaxBytes < 0 || c.Files.OfficePreviewMaxOutputBytes < 0 ||
		c.Files.OfficePreviewTimeoutSeconds < 0 || c.Files.OfficePreviewConcurrency < 0 ||
		c.Files.OfficePreviewCacheRetentionHours < 0 {
		problems = append(problems, fmt.Errorf("files Office preview limits must not be negative"))
	}
	if serviceURL := strings.TrimSpace(c.Files.OfficePreviewServiceURL); serviceURL != "" {
		parsed, err := url.Parse(serviceURL)
		if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Host == "" || parsed.User != nil || parsed.RawQuery != "" || parsed.Fragment != "" {
			problems = append(problems, fmt.Errorf("files.officePreviewServiceUrl must be an absolute HTTP(S) URL without credentials, query, or fragment"))
		}
		if len(c.Files.OfficePreviewServiceToken) < 32 {
			problems = append(problems, fmt.Errorf("files.officePreviewServiceToken must contain at least 32 characters when the service URL is configured"))
		}
	}
	if strings.TrimSpace(c.Docker.Socket) == "" && strings.TrimSpace(c.Docker.Host) == "" {
		problems = append(problems, fmt.Errorf("docker.socket or docker.host is required"))
	}
	if endpoint := c.Docker.Endpoint(); endpoint != "" {
		parsed, err := url.Parse(endpoint)
		if err != nil || (parsed.Scheme != "unix" && parsed.Scheme != "tcp" && parsed.Scheme != "http" && parsed.Scheme != "https") {
			problems = append(problems, fmt.Errorf("docker endpoint must use unix, tcp, http, or https"))
		}
	}
	if c.Security.ReauthenticationWindowSeconds <= 0 {
		problems = append(problems, fmt.Errorf("security.reauthenticationWindowSeconds must be positive"))
	}
	if len(c.Security.SecretKey) < 16 {
		problems = append(problems, fmt.Errorf("security.secretKey must contain at least 16 characters"))
	}
	c.Bootstrap = c.Bootstrap.Normalized()
	if !validBootstrapUsername(c.Bootstrap.AdminUsername) {
		problems = append(problems, fmt.Errorf("bootstrap.adminUsername must contain 3..32 safe characters"))
	}
	if len([]rune(c.Bootstrap.AdminDisplayName)) > 80 {
		problems = append(problems, fmt.Errorf("bootstrap.adminDisplayName must contain at most 80 characters"))
	}
	if c.Bootstrap.AdminPassword != "" && weakBootstrapPassword(c.Bootstrap.AdminPassword) {
		problems = append(problems, fmt.Errorf("bootstrap.adminPassword must contain at least 12 characters and must not be a known default"))
	}
	if c.Security.RequireSecureSecrets {
		password := strings.ToLower(strings.TrimSpace(c.Database.Password))
		secret := strings.ToLower(strings.TrimSpace(c.Security.SecretKey))
		weakPasswords := map[string]struct{}{
			"": {}, "120110": {}, "password": {}, "changeme": {}, "change-me": {}, "file-password": {},
		}
		_, knownWeakPassword := weakPasswords[password]
		if len(c.Database.Password) < 12 || knownWeakPassword {
			problems = append(problems, fmt.Errorf("database.password is too weak for production"))
		}
		if len(c.Security.SecretKey) < 32 || strings.Contains(secret, "change-me") ||
			strings.Contains(secret, "local-remotee") || secret == "0123456789abcdef" {
			problems = append(problems, fmt.Errorf("security.secretKey is too weak for production"))
		}
		if !c.Security.SecureCookies {
			problems = append(problems, fmt.Errorf("security.secureCookies must be enabled for production"))
		}
		metricsToken := strings.ToLower(strings.TrimSpace(c.Observability.MetricsToken))
		if len(c.Observability.MetricsToken) < 32 || strings.Contains(metricsToken, "change-this") ||
			strings.Contains(metricsToken, "change-me") || strings.Contains(metricsToken, "local-observability") {
			problems = append(problems, fmt.Errorf("observability.metricsToken is too weak for production"))
		}
	}
	if c.UI.Root == "" {
		configDir := filepath.Dir(configPath)
		c.UI.Root = filepath.Clean(filepath.Join(configDir, "..", "ui"))
	}
	if c.Database.MaxConnections == 0 {
		c.Database.MaxConnections = 16
	}
	if c.Database.MinConnections < 0 || c.Database.MinConnections > c.Database.MaxConnections {
		problems = append(problems, fmt.Errorf("database.minConnections is invalid"))
	}
	if c.Files.IndexBatchSize <= 0 {
		c.Files.IndexBatchSize = 5000
	}
	if c.Docker.StackSecretKey == "" {
		c.Docker.StackSecretKey = c.Security.SecretKey
	}
	return errors.Join(problems...)
}
