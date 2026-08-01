package stacks

import "github.com/qunv/remotee/internal/access"

type Project struct {
	ID              int64
	Key             string
	Name            string
	Description     string
	MaxEnvironments int
	MaxResources    int
	MaxPreviews     int
	Role            access.Role
	CreatedAt       string
	UpdatedAt       string
}

type Environment struct {
	ID            int64
	ProjectID     int64
	ProjectKey    string
	Key           string
	Name          string
	Kind          string
	NamingPrefix  string
	MaxResources  int
	Ephemeral     bool
	ResourceCount int
	CreatedAt     string
	UpdatedAt     string
}

type Server struct {
	ID               int64
	Key              string
	Name             string
	Type             string
	Endpoint         string
	AgentTokenCipher []byte
	Enabled          bool
	ConcurrencyLimit int
	TimeoutSeconds   int
	HealthStatus     string
	HealthMessage    string
	LastCheckedAt    string
	CreatedAt        string
	UpdatedAt        string
}

type ResourceScope struct {
	ProjectID       int64
	ProjectKey      string
	ProjectName     string
	EnvironmentID   int64
	EnvironmentKey  string
	EnvironmentName string
	EnvironmentKind string
	NamingPrefix    string
	ServerID        int64
	ServerKey       string
	ServerName      string
	ServerType      string
	Role            access.Role
}

type ProjectMember struct {
	ProjectID   int64
	UserID      int64
	Username    string
	DisplayName string
	Role        access.Role
	GrantedAt   string
}

type PreviewPolicy struct {
	StackID              int64
	Enabled              bool
	Provider             string
	HookTokenHash        string
	WebhookSecretCipher  []byte
	DomainSuffix         string
	ServiceName          string
	TargetPort           int
	PublishedPortEnv     string
	TTLMinutes           int
	MaxPreviews          int
	AllowForks           bool
	SecretPolicy         string
	CallbackURL          string
	CallbackSecretCipher []byte
	CreatedBy            int64
	CreatedAt            string
	UpdatedAt            string
}

type PreviewEnvironment struct {
	ID                   int64
	PolicyStackID        int64
	PreviewStackID       int64
	ManagedEnvironmentID int64
	ExternalID           string
	EnvironmentKey       string
	SourceRevision       string
	SourceNamespace      string
	Forked               bool
	Domain               string
	PublishedPort        int
	Status               string
	LastError            string
	CallbackStatus       string
	ExpiresAt            string
	ClosedAt             string
	CreatedAt            string
	UpdatedAt            string
}

type TerminalCapability struct {
	ID          int64
	UserID      int64
	SessionID   string
	StackID     int64
	ServerID    int64
	ServiceName string
	ContainerID string
	Command     []string
	ExpiresAt   string
}
