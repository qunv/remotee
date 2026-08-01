package stacks

import "github.com/qunv/remotee/internal/access"

type ExternalDeployment struct {
	Deployment
	StackKey        string
	StackName       string
	ProjectID       int64
	ProjectKey      string
	ProjectName     string
	EnvironmentID   int64
	EnvironmentKey  string
	EnvironmentName string
	ServerID        int64
	ServerKey       string
	ServerName      string
}

type IntegrationProfile struct {
	ID                int64
	ProjectID         int64
	ProjectKey        string
	ProjectName       string
	Key               string
	Name              string
	Kind              string
	Config            map[string]any
	CredentialsCipher []byte
	Enabled           bool
	ConnectionStatus  string
	LastError         string
	CreatedBy         int64
	CreatedAt         string
	UpdatedAt         string
}

type IntegrationConnectionState struct {
	ID        int64
	ProfileID int64
	UserID    int64
	StateHash string
	ExpiresAt string
	UsedAt    string
}

type ExternalProject struct {
	ID   int64
	Key  string
	Name string
	Role access.Role
}
